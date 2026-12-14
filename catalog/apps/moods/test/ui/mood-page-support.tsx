import type { DeviceInfo, Language, LiveMessage } from "@meetsanctum/app-sdk";
import {
  AppScope,
  LanguageProvider,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import type { Mood } from "../../src/ui/mood-draft";
import type { RoomSchedule } from "../../src/ui/schedules";
import { MoodsProvider } from "../../src/ui/state";
import { places as home } from "../moods/home";
import { desk, lamp, relax, work } from "./mood-fixtures";
import { fakeClient } from "./support";

export function moodPageTest() {
  const places = {
    ...home,
    rooms: home.rooms.filter((room) => room.id === "office"),
  };

  let root: Root;
  let container: HTMLDivElement;
  let client: ReturnType<typeof fakeClient>;
  const openDevice = vi.fn<PageProps["openDevice"]>();
  const data = {
    moods: [] as Mood[],
    devices: [] as DeviceInfo[],
    refusals: {} as Record<string, string>,
  };
  const officeSchedule: RoomSchedule = {
    roomId: "office",
    scheduled: [],
    turnOn: "followSchedule",
    snapshot: null,
  };
  const open = vi.fn();
  const back = vi.fn();

  function answer(action: string, input: { id?: string }) {
    if (data.refusals[action]) {
      return Promise.reject(
        Object.assign(new Error("refused"), { code: data.refusals[action] }),
      );
    }
    switch (action) {
      case "moods.moods":
        return Promise.resolve(data.moods);
      case "moods.schedules":
        return Promise.resolve([officeSchedule]);
      case "moods.motion":
        return Promise.resolve([]);
      case "moods.deleteMood":
        data.moods = data.moods.filter((mood) => mood.id !== input.id);
        return Promise.resolve({ id: input.id });
      case "moods.createMood":
        return Promise.resolve({ ...input, id: "new" });
      case "moods.updateMood":
        return Promise.resolve({ ...input, roomId: "office", smart: null });
      case "moods.orderMoods":
        return Promise.resolve({ moodIds: [] });
      default:
        return Promise.resolve({ switched: 1, failed: [] });
    }
  }

  async function show(
    Page: ComponentType<PageProps>,
    params: PageProps["params"],
  ) {
    client = fakeClient();
    client.devices.mockResolvedValue(data.devices);
    client.places.mockResolvedValue(places);
    client.call.mockImplementation(answer);
    const render = (language: Language) =>
      act(async () => {
        root.render(
          <LanguageProvider language={language}>
            <AppScope client={client}>
              <MoodsProvider>
                <Page
                  params={params}
                  open={open}
                  back={back}
                  openSettings={() => {}}
                  openDevice={openDevice}
                  openHousehold={() => {}}
                  openAiModels={() => {}}
                  addDevices={() => {}}
                />
              </MoodsProvider>
            </AppScope>
          </LanguageProvider>,
        );
      });
    await render("en");
    return render;
  }

  const calls = (action: string) =>
    client.call.mock.calls
      .filter(([id]) => id === action)
      .map(([, input]) => input);

  async function report(device: DeviceInfo) {
    const listener = client.subscribe.mock.calls.at(-1) as unknown as [
      { message: (message: LiveMessage) => void },
    ];
    await act(async () => {
      listener[0].message({ type: "device", id: device.id, device });
    });
  }

  beforeEach(() => {
    // Radix's slider measures itself.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    data.moods = [relax, work];
    data.devices = [desk, lamp];
    data.refusals = {};
    openDevice.mockReset();
    open.mockReset();
    back.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  return {
    data,
    places,
    get root() {
      return root;
    },
    get container() {
      return container;
    },
    get client() {
      return client;
    },
    openDevice,
    open,
    back,
    show,
    calls,
    report,
  };
}
