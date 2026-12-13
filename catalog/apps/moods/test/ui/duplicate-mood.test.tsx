// @vitest-environment jsdom
import { AppScope, type PageProps } from "@meetsanctum/ui-sdk";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createMood } from "../../src/moods/actions.js";
import { MoodPage } from "../../src/ui/mood-editor";
import { MainPage } from "../../src/ui/pages";
import { MoodsProvider } from "../../src/ui/state";
import { places } from "../moods/home";
import { desk, lamp, work } from "./mood-fixtures";
import { fakeClient } from "./support";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("saves a duplicate from the tile menu as a new mood with the copied settings", async () => {
  const original = { ...work, preset: "reading", includeNewLights: false };
  const client = fakeClient();
  client.places.mockResolvedValue(places);
  client.devices.mockResolvedValue([desk, lamp]);
  client.call.mockImplementation(async (action, input) => {
    switch (action) {
      case "moods.moods":
        return [original];
      case "moods.schedules":
      case "moods.motion":
        return [];
      case "moods.createMood":
        return { ...createMood.input.parse(input), id: "copy", smart: null };
      default:
        throw new Error(`Unexpected action ${action}`);
    }
  });
  const open = vi.fn<PageProps["open"]>();
  const back = vi.fn();
  async function show(
    Page: ComponentType<PageProps>,
    params: PageProps["params"],
  ) {
    await act(async () => {
      root.render(
        <AppScope client={client}>
          <MoodsProvider>
            <Page
              params={params}
              open={open}
              back={back}
              openSettings={() => {}}
              openDevice={() => {}}
              openHousehold={() => {}}
              openAiModels={() => {}}
              addDevices={() => {}}
            />
          </MoodsProvider>
        </AppScope>,
      );
    });
  }

  await show(MainPage, {});
  const menu = container.querySelector<HTMLButtonElement>(
    '[aria-label="Options for Work in Office"]',
  )!;
  await act(async () => {
    menu.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  const duplicate = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ].find((item) => item.textContent === "Duplicate")!;
  expect(duplicate).toBeDefined();
  await act(async () => duplicate.click());
  expect(open).toHaveBeenCalledExactlyOnceWith("mood", {
    room: "office",
    copy: original.id,
  });
  const [, params] = open.mock.lastCall!;
  await show(MoodPage, params!);
  expect(container.querySelector<HTMLInputElement>("#mood-name")?.value).toBe(
    "Work copy",
  );
  const save = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Save",
  )!;
  expect(save.disabled).toBe(false);
  await act(async () => save.click());
  expect(
    client.call.mock.calls.filter(([action]) => action === "moods.createMood"),
  ).toEqual([
    [
      "moods.createMood",
      {
        roomId: original.roomId,
        name: "Work copy",
        icon: original.icon,
        lights: original.lights,
        preset: original.preset,
        includeNewLights: original.includeNewLights,
      },
    ],
  ]);
  expect(
    client.call.mock.calls.some(([action]) => action === "moods.updateMood"),
  ).toBe(false);
  expect(back).toHaveBeenCalledTimes(1);
});
