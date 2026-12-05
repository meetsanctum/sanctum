import type {
  AppInfo,
  DeviceInfo,
  Hearing,
  Language,
  LiveMessage,
} from "@meetsanctum/app-sdk";
import {
  AppScope,
  HomeTimeZoneProvider,
  LanguageProvider,
  type AppClient,
  type LiveListener,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import type { AssistantModel } from "../../src/index";
import ui from "../../src/ui/index";

export const speaker = (
  id: string,
  name: string,
  roomId: string | null,
  options: { muted?: boolean; offline?: boolean; listens?: boolean } = {},
): DeviceInfo =>
  ({
    id,
    name,
    roomId,
    availability: options.offline ? "offline" : "online",
    capabilities: [
      {
        id: "audio",
        kind: "audio",
        features: {
          listens: options.listens ?? true,
          announces: true,
          mutes: true,
        },
        state: { muted: options.muted ?? false },
      },
    ],
  }) as unknown as DeviceInfo;

export function fakeClient(options: {
  hearing: Hearing;
  devices?: DeviceInfo[];
  /** The home's AI model, none unless said. */
  source?: AssistantModel["source"];
  /** The Assistant's settings, its defaults unless said. */
  settings?: Record<string, string>;
}) {
  const app = {
    id: "sanctum.assistant",
    name: "Assistant",
    version: "0.2.0",
    pages: ["main", "setup"],
    permissions: [],
  } as unknown as AppInfo;
  const listeners = new Set<LiveListener>();
  const call = vi.fn(async () => ({ source: options.source ?? null }));
  const client = {
    app,
    call,
    hearing: async () => options.hearing,
    settings: async () =>
      options.settings ?? { archiveAfter: "30", deleteAfter: "30" },
    devices: vi.fn(async () => options.devices ?? []),
    places: async () => ({
      home: { name: "Home" },
      floors: [],
      rooms: [
        { id: "office", name: "Office", floorId: null },
        { id: "kitchen", name: "Kitchen", floorId: null },
      ],
      zones: [],
    }),
    subscribe: (listener: LiveListener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as AppClient;
  const push = (message: LiveMessage) =>
    act(() => {
      for (const listener of listeners) listener.message?.(message);
    });
  const refresh = () =>
    act(async () => {
      for (const listener of listeners) listener.refresh?.();
    });
  return { client, call, push, refresh };
}

let root: Root;
export let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

export function pageProps() {
  return {
    params: {},
    open: vi.fn(),
    back: vi.fn(),
    openSettings: vi.fn(),
    openDevice: vi.fn(),
    openHousehold: vi.fn(),
    openAiModels: vi.fn(),
    addDevices: vi.fn(),
  } satisfies PageProps;
}

export async function show(
  client: AppClient,
  page = "main",
  props: PageProps = pageProps(),
  timeZone?: string,
  /** The screen's language, English unless said. */
  language: Language = "en",
) {
  const Page = ui.pages[page]!;
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <AppScope client={client}>
          <HomeTimeZoneProvider timeZone={timeZone}>
            <Page {...props} />
          </HomeTimeZoneProvider>
        </AppScope>
      </LanguageProvider>,
    );
  });
  return props;
}

export const text = () => container.textContent ?? "";
export const button = (name: string) =>
  [...container.querySelectorAll("button")].find((each) =>
    each.textContent?.includes(name),
  )!;
export const press = (name: string) => act(() => button(name).click());
