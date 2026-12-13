// @vitest-environment jsdom
import type {
  DeviceInfo,
  OutsideChange,
  OutsideSettings,
  Places,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { HouseholdSection } from "../src/settings-household";

// Settings → Household's outside temperature: Weather until someone
// chooses, any temperature sensor, or none, saved with the household's
// details; Weather's history is kept only on its own switch, which asks
// before deleting it.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const now = Date.parse("2026-12-13T12:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(now - minutes * 60_000).toISOString();
const weatherSource = {
  kind: "weather" as const,
  app: "sanctum.weather",
  key: "forecast",
};

const home = {
  name: "Lake house",
  timeZone: "Europe/Zurich",
  coordinates: { latitude: 47.3769, longitude: 8.5417, elevation: 408 },
  temperatureUnit: "celsius",
  hourCycle: "24h",
  language: "en",
};

const places = {
  home: {},
  floors: [],
  rooms: [{ id: "garden", name: "Garden", floorId: null }],
  zones: [],
} as unknown as Places;

function sensor(id: string, name: string, value: number, at: string) {
  return {
    id,
    name,
    roomId: "garden",
    availability: "online",
    capabilities: [
      {
        id: "temperature",
        kind: "sensor",
        features: { measures: "temperature" },
        state: { value },
        observed: { value },
        changedAt: at,
        reportedAt: at,
      },
    ],
  } as unknown as DeviceInfo;
}

let root: Root;
let container: HTMLDivElement;
let outside: OutsideSettings;
let changes: OutsideChange[];
let located: boolean;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  changes = [];
  located = true;
  outside = {
    chosen: null,
    removed: null,
    weatherHistoryKept: true,
    reading: {
      source: weatherSource,
      temperatureC: 4.5,
      observedAt: minutesAgo(10),
      outOfDate: false,
      outOfDateAt: null,
    },
    weather: [
      {
        ...weatherSource,
        name: "Weather",
        temperatureC: 4.5,
        observedAt: minutesAgo(10),
      },
    ],
  };
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    switch (path) {
      case "/api/places/home":
        return located ? home : { ...home, coordinates: null };
      case "/api/outside":
        return outside;
      case "/api/outside/update": {
        const change = init.json as OutsideChange;
        changes.push(change);
        outside = {
          ...outside,
          ...(change.chosen && { chosen: change.chosen, removed: null }),
          ...(change.weatherHistoryKept !== undefined && {
            weatherHistoryKept: change.weatherHistoryKept,
          }),
        };
        return outside;
      }
      default:
        throw new Error(`Unexpected request: ${path}`);
    }
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function render(devices: DeviceInfo[] = []) {
  await act(async () =>
    root.render(<HouseholdSection devices={devices} places={places} />),
  );
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => each.textContent === name,
  )!;
const picker = () =>
  container.querySelector<HTMLButtonElement>('button[id$="-picker"]')!;
const keepHistory = () =>
  container.querySelector<HTMLButtonElement>('[role="switch"][id$="-kept"]');
const option = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
    each.getAttribute("aria-label")?.startsWith(name),
  )!;

async function press(element: Element) {
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    (element as HTMLElement).click();
  });
}

describe("the outside temperature in Settings → Household", () => {
  it("shows Weather while the home follows it, with its history switch", async () => {
    await render();
    expect(picker().textContent).toContain("Weather");
    expect(picker().textContent).toContain("4.5");
    expect(keepHistory()?.getAttribute("aria-checked")).toBe("true");
    expect(button("Save").disabled).toBe(true);
  });

  it("saves a sensor, which keeps its own history", async () => {
    await render([sensor("garden", "Garden Sensor", 2.6, minutesAgo(3))]);
    await press(picker());
    expect(option("Weather").getAttribute("aria-label")).toContain(
      "Forecast for where the home is · default",
    );
    await press(option("Garden Sensor"));
    expect(keepHistory()).toBeNull();
    expect(container.textContent).toContain(
      "Garden Sensor keeps its own history.",
    );
    await act(async () => button("Save").click());
    expect(changes).toEqual([
      {
        chosen: { kind: "device", device: "garden", capability: "temperature" },
      },
    ]);
    expect(button("Save").disabled).toBe(true);
  });

  it("asks before it deletes Weather's history, and keeps it on Cancel", async () => {
    await render();
    await act(async () => keepHistory()!.click());
    await act(async () => button("Save").click());
    expect(document.body.textContent).toContain(
      "Stop keeping outside temperature history?",
    );
    await act(async () => button("Cancel").click());
    expect(changes).toEqual([]);

    await act(async () => button("Save").click());
    await act(async () => button("Delete history").click());
    expect(changes).toEqual([{ weatherHistoryKept: false }]);
  });

  it("says when the chosen sensor is out of date, or was removed", async () => {
    outside.chosen = {
      kind: "device",
      device: "garden",
      capability: "temperature",
    };
    await render([
      sensor("garden", "Garden Sensor", 2.6, minutesAgo(3 * 24 * 60 + 5)),
    ]);
    expect(container.textContent).toContain(
      "Out of date. Garden Sensor last reported 3 days ago. Until it reports again, apps and automations treat 2.6°C as out of date.",
    );

    await act(async () => root.unmount());
    root = createRoot(container);
    outside = {
      ...outside,
      chosen: { kind: "none" },
      removed: "Garden Sensor",
      reading: null,
    };
    await render();
    expect(container.textContent).toContain(
      "Garden Sensor was removed, so the home has no outside temperature. Choose another source.",
    );
  });

  it("offers Weather only once the home knows where it is", async () => {
    outside = { ...outside, weather: [], reading: null };
    located = false;
    await render();
    await press(picker());
    expect(option("Weather").getAttribute("aria-disabled")).toBe("true");
    expect(option("Weather").getAttribute("aria-label")).toContain(
      "Weather needs to know where the home is. Set it above.",
    );
  });
});
