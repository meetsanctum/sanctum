import {
  picked,
  type AppInfo,
  type EntityInfo,
  type Forecast,
  type Language,
  type LiveMessage,
  type SunTimes,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  AppScope,
  HomeTimeZoneProvider,
  LanguageProvider,
  TemperatureUnitProvider,
  type AppClient,
  type LiveListener,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import { weatherCard } from "../../src/card";
import ui from "../../src/ui/index";
import { forecast, morning } from "../sample";

export const sun: SunTimes = {
  date: "2026-10-29",
  timeZone: "Europe/Zurich",
  days: [
    {
      date: "2026-10-28",
      sunrise: "2026-10-28T06:04:00.000Z",
      sunset: "2026-10-28T16:17:40.000Z",
      solarNoon: "2026-10-28T11:10:50.000Z",
    },
    {
      date: "2026-10-29",
      sunrise: "2026-10-29T06:05:30.452Z",
      sunset: "2026-10-29T16:16:02.464Z",
      solarNoon: "2026-10-29T11:10:46.458Z",
    },
    {
      date: "2026-10-30",
      sunrise: "2026-10-30T06:07:00.862Z",
      sunset: "2026-10-30T16:14:26.000Z",
      solarNoon: "2026-10-30T11:10:43.000Z",
    },
  ],
};
export const entity = (
  key: string,
  type: string,
  state: unknown,
  name = "Home",
): EntityInfo => ({
  app: "sanctum.weather",
  key,
  type,
  name,
  state,
  updatedAt: "2026-10-29T08:58:00.000Z",
});

export function fakeClient(entities: EntityInfo[]) {
  const listeners = new Set<LiveListener>();
  const app: AppInfo = {
    id: "sanctum.weather",
    name: "Weather",
    version: "0.2.0",
    icon: { glyph: "cloud-sun", color: "sky" },
    pages: ["main"],
    permissions: ["places.location", "net:api.open-meteo.com"],
    requests: [],
    state: "running",
    settings: null,
    provides: {
      entities: [],
      widgets: [
        {
          id: weatherCard.id,
          title: picked(weatherCard.title, "en"),
          size: weatherCard.size,
        },
      ],
      roomSections: [],
      devicePages: [],
    },
  };
  const client: AppClient = {
    app,
    call: vi.fn(),
    places: vi.fn(),
    devices: vi.fn(),
    command: vi.fn(),
    entities: vi.fn(async () => entities),
    settings: vi.fn(async () => ({})),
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
  return {
    client,
    push,
    refresh: () => {
      for (const listener of listeners) listener.refresh?.();
    },
  };
}

let root: Root;
export let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The device is in Los Angeles, so a time still written in its zone fails.
  vi.stubEnv("TZ", "America/Los_Angeles");
  // Ten in the morning in Zurich, two minutes after the forecast was fetched.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(morning);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

export const sunEntity = entity("sun", "sun", sun);
export const forecastEntity = (state: Forecast = forecast) =>
  entity("forecast", "weather.forecast", state);
export const shown = [sunEntity, forecastEntity()];

// Its page as the shell shows it, in the unit and the time zone the home
// shows, or before the shell knows the unit, and in the screen's language.
export async function show(
  client: AppClient,
  unit: TemperatureUnit | "unknown" = "celsius",
  hourCycle: HourCycle = "24h",
  timeZone = "Europe/Zurich",
  language: Language = "en",
) {
  const Main = ui.pages.main!;
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <TemperatureUnitProvider unit={unit === "unknown" ? undefined : unit}>
          <HomeTimeZoneProvider timeZone={timeZone} hourCycle={hourCycle}>
            <AppScope client={client}>
              <Main
                params={{}}
                open={() => {}}
                back={() => {}}
                openSettings={() => {}}
                openDevice={() => {}}
                openHousehold={() => {}}
                openAiModels={() => {}}
                addDevices={() => {}}
              />
            </AppScope>
          </HomeTimeZoneProvider>
        </TemperatureUnitProvider>
      </LanguageProvider>,
    );
  });
  return container.textContent ?? "";
}

// A section of the page, by its heading.
export const section = (title: string) => {
  const heading = [...container.querySelectorAll("h2")].find(
    (each) => each.textContent === title,
  );
  return heading?.closest("section") ?? null;
};
export const texts = (within: Element | null, selector: string) =>
  [...(within?.querySelectorAll(selector) ?? [])].map(
    (each) => each.textContent,
  );
// A time as the home writes it with 24 hours, such as 07:05 or 16:00.
export const time = (hour: number, minute = "00") =>
  `${String(hour).padStart(2, "0")}:${minute}`;
