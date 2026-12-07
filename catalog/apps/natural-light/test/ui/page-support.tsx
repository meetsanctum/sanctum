import type {
  AppInfo,
  AppSettings,
  CapabilityInfo,
  DeviceInfo,
  EntityInfo,
  Language,
  LiveMessage,
  Places,
} from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  AppScope,
  HomeTimeZoneProvider,
  LanguageProvider,
  type AppClient,
  type LiveListener,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import { defaultCurve } from "../../src/settings.js";
import { previewOf, type Preview } from "../../src/preview.js";
import { sunToday } from "../../src/sun.js";
import type { TargetState } from "../../src/target.js";
import ui from "../../src/ui/index";

// What Natural Light's page tests share: today's curve in Zurich, lights,
// their targets, a client that answers for the core, and the page as the
// shell shows it, in the screen's language.

export const zurich = {
  latitude: 47.3769,
  longitude: 8.5417,
  elevation: null,
  timeZone: "Europe/Zurich",
};
export const now = new Date("2026-10-29T09:00:00Z");
export const today: Preview = previewOf(
  defaultCurve,
  sunToday(zurich, now)!,
  now,
);

const light = (colorTemperature: boolean): CapabilityInfo => ({
  id: "light",
  kind: "light",
  features: {
    brightness: true,
    colorTemperature: colorTemperature ? { min: 153, max: 454 } : null,
    color: false,
  },
  state: { on: true, brightness: 80 },
  observed: { on: true, brightness: 80 },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
});
export const device = (
  id: string,
  name: string,
  colorTemperature = true,
  roomId: string | null = null,
): DeviceInfo => ({
  id,
  name,
  driver: "sanctum.zigbee",
  manufacturer: null,
  model: null,
  roomId,
  driverName: name,
  type: "light",
  availability: "online",
  lastSeenAt: null,
  firmware: null,
  probe: false,
  identify: false,
  battery: null,
  batteryLow: null,
  shownAs: null,
  ownType: "light",
  leftAt: null,
  problem: null,
  capabilities: [light(colorTemperature)],
});
export const target = (
  id: string,
  status: TargetState["status"],
): EntityInfo<TargetState> => ({
  app: "sanctum.natural-light",
  key: `${id}/light`,
  type: "naturalLight.target",
  name: id,
  state: {
    device: id,
    capability: "light",
    status,
    colorTemperature: status === "waiting" ? null : 290,
    brightness: status === "waiting" ? null : 92,
  },
  updatedAt: now.toISOString(),
});

export function fakeClient(options: {
  devices: DeviceInfo[];
  entities: EntityInfo[];
  preview: Preview | null;
  /** The home's rooms; without them, it may not read rooms. */
  places?: Places;
  settings?: AppSettings;
}) {
  const listeners = new Set<LiveListener>();
  const app: AppInfo = {
    id: "sanctum.natural-light",
    name: "Natural Light",
    version: "0.1.0",
    icon: { glyph: "sun", color: "sun" },
    pages: ["main"],
    permissions: ["places.location", "devices.control:light"],
    requests: [],
    state: "running",
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  };
  const call = vi.fn(
    async (action: string, _input: unknown): Promise<unknown> =>
      action === "naturalLight.preview" ? options.preview : null,
  );
  const client: AppClient = {
    app,
    call: call as AppClient["call"],
    places: vi.fn(async () => {
      if (!options.places) throw new Error("It needs places.read");
      return options.places;
    }),
    devices: vi.fn(async () => options.devices),
    command: vi.fn(),
    entities: vi.fn(async () => options.entities),
    settings: vi.fn(async () => options.settings ?? {}),
    hearing: vi.fn(),
    capturePresses: vi.fn(),
    ask: vi.fn(async () => true),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const push = (message: LiveMessage) => {
    for (const listener of listeners) listener.message?.(message);
  };
  const refresh = () => {
    for (const listener of listeners) listener.refresh?.();
  };
  return { client, call, push, refresh };
}

let root: Root;
export let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The device is in Los Angeles, so a time still written in its zone fails.
  vi.stubEnv("TZ", "America/Los_Angeles");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

export async function show(
  client: AppClient,
  openSettings = () => undefined,
  hourCycle: HourCycle = "24h",
  language: Language = "en",
) {
  const Page = ui.pages.main!;
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <HomeTimeZoneProvider timeZone="Europe/Zurich" hourCycle={hourCycle}>
          <AppScope client={client}>
            <Page
              params={{}}
              open={() => undefined}
              back={() => undefined}
              openSettings={openSettings}
              openDevice={() => undefined}
              openHousehold={() => undefined}
              openAiModels={() => undefined}
              addDevices={() => undefined}
            />
          </AppScope>
        </HomeTimeZoneProvider>
      </LanguageProvider>,
    );
  });
  return container.textContent ?? "";
}

export const rows = () =>
  [...container.querySelectorAll("li")].map((each) => each.textContent);
