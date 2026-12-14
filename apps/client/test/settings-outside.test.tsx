// @vitest-environment jsdom
import type {
  DeviceInfo,
  OutsideChange,
  OutsideSettings,
  Places,
} from "@meetsanctum/app-sdk";
import type { LiveFeed, LiveListener } from "@meetsanctum/ui-sdk";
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
  currency: "CHF",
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
let listener: LiveListener | undefined;
const live: LiveFeed = {
  subscribe(next) {
    listener = next;
    return () => {
      listener = undefined;
    };
  },
};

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
        // Weather names its forecast after the place: here, the home.
        ...weatherSource,
        name: "Lake house",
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
    root.render(
      <HouseholdSection devices={devices} places={places} live={live} />,
    ),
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

  it("calls Weather Weather, not by the place its forecast is for", async () => {
    await render();
    expect(picker().textContent).toContain("Weather");
    expect(picker().textContent).not.toContain("Lake house");
    expect(picker().getAttribute("aria-label")).toMatch(
      /^Outside temperature: Weather, /,
    );

    // With two forecasts, the place tells them apart.
    outside.weather.push({
      app: "sanctum.example",
      key: "forecast",
      name: "Ferienhaus",
      temperatureC: 9,
      observedAt: minutesAgo(5),
    });
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    await press(picker());
    const rows = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].map((each) => each.getAttribute("aria-label"));
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Weather, Forecast for Lake house · default/),
        expect.stringMatching(/^Weather, Forecast for Ferienhaus/),
      ]),
    );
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
      "Out of date. Garden Sensor last reported 3 days ago. Until it reports again, apps treat 2.6°C as out of date.",
    );

    outside = {
      ...outside,
      chosen: { kind: "none" },
      removed: "Garden Sensor",
      reading: null,
    };
    await act(async () =>
      listener?.message?.({ type: "outside", temperature: null }),
    );
    expect(container.textContent).toContain(
      "Garden Sensor was removed, so the home has no outside temperature. Choose another source.",
    );
  });

  it("saves an explicit None before Weather has a forecast", async () => {
    outside = { ...outside, weather: [], reading: null };
    await render();
    expect(button("Save").disabled).toBe(true);
    await press(picker());
    await press(option("None"));
    expect(button("Save").disabled).toBe(false);
    await act(async () => button("Save").click());
    expect(changes).toEqual([{ chosen: { kind: "none" } }]);
    expect(button("Save").disabled).toBe(true);
  });

  it("keeps a source picked while an earlier choice is saving", async () => {
    await render([
      sensor("garden", "Garden Sensor", 2.6, minutesAgo(3)),
      sensor("terrace", "Terrace Sensor", 3, minutesAgo(3)),
    ]);
    await press(picker());
    await press(option("Garden Sensor"));
    const handle = vi.mocked(coreJson).getMockImplementation()!;
    let finish!: (answer: OutsideSettings) => void;
    vi.mocked(coreJson).mockImplementation((path, init) =>
      path === "/api/outside/update"
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : handle(path, init),
    );
    await act(async () => button("Save").click());
    await press(picker());
    await press(option("Terrace Sensor"));
    await act(async () =>
      finish({
        ...outside,
        chosen: { kind: "device", device: "garden", capability: "temperature" },
      }),
    );
    expect(picker().textContent).toContain("Terrace Sensor");
    expect(button("Save").disabled).toBe(false);
    vi.mocked(coreJson).mockImplementation(handle);
    await act(async () => button("Save").click());
    expect(changes).toEqual([
      {
        chosen: {
          kind: "device",
          device: "terrace",
          capability: "temperature",
        },
      },
    ]);
  });

  it("reloads history settings when the live connection refreshes", async () => {
    await render();
    outside = { ...outside, weatherHistoryKept: false };
    await act(async () => listener?.refresh?.());
    expect(keepHistory()?.getAttribute("aria-checked")).toBe("false");
    expect(button("Save").disabled).toBe(true);
  });

  it.each([
    { olderFails: false, newerFails: false },
    { olderFails: true, newerFails: false },
    { olderFails: false, newerFails: true },
  ])(
    "keeps the latest settings load when responses arrive out of order: %o",
    async ({ olderFails, newerFails }) => {
      await render();
      const pending = () => {
        let resolve!: (answer: OutsideSettings) => void;
        let reject!: (error: Error) => void;
        const promise = new Promise<OutsideSettings>((yes, no) => {
          resolve = yes;
          reject = no;
        });
        return { promise, resolve, reject };
      };
      const older = pending();
      const newer = pending();
      vi.mocked(coreJson)
        .mockImplementationOnce(() => older.promise)
        .mockImplementationOnce(() => newer.promise);
      await act(async () => {
        listener?.message?.({
          type: "entity",
          app: weatherSource.app,
          key: weatherSource.key,
          entity: null,
          was: "weather.forecast",
        });
        listener?.message?.({ type: "outside", temperature: null });
      });
      await act(async () => {
        if (newerFails) newer.reject(new Error("offline"));
        else newer.resolve({ ...outside, weatherHistoryKept: false });
      });
      const assertLatest = () => {
        if (newerFails) {
          expect(
            container.querySelector('[role="alert"]')?.textContent,
          ).toContain("Outside temperature settings couldn’t be loaded");
          expect(button("Try again").disabled).toBe(false);
        } else {
          expect(container.querySelector('[role="alert"]')).toBeNull();
          expect(keepHistory()?.getAttribute("aria-checked")).toBe("false");
        }
      };
      assertLatest();
      await act(async () => {
        if (olderFails) older.reject(new Error("offline"));
        else older.resolve(outside);
      });
      assertLatest();
    },
  );

  it("keeps loading until the latest settings request finishes", async () => {
    await render();
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("offline"));
    await act(async () => listener?.refresh?.());
    let finishOlder!: (answer: OutsideSettings) => void;
    let finishNewer!: (answer: OutsideSettings) => void;
    vi.mocked(coreJson)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOlder = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNewer = resolve;
          }),
      );
    await act(async () => {
      listener?.refresh?.();
      listener?.refresh?.();
    });
    await act(async () => finishOlder(outside));
    expect(button("Try again").disabled).toBe(true);
    await act(async () => finishNewer(outside));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows the active reading's expiry after a live update", async () => {
    outside = {
      ...outside,
      reading: { ...outside.reading!, observedAt: minutesAgo(23 * 60) },
      weather: [{ ...outside.weather[0]!, observedAt: minutesAgo(23 * 60) }],
    };
    await render();
    expect(container.textContent).not.toContain("Out of date.");
    vi.setSystemTime(now + 60 * 60_000);
    outside = { ...outside, reading: { ...outside.reading!, outOfDate: true } };
    await act(async () =>
      listener?.message?.({ type: "outside", temperature: outside.reading }),
    );
    expect(container.textContent).toContain(
      "Out of date. Weather last reported a day ago.",
    );
  });

  it.each([false, true])(
    "recovers from an outside settings load failure after loading: %s",
    async (loaded) => {
      const handle = vi.mocked(coreJson).getMockImplementation()!;
      if (loaded) await render();
      vi.mocked(coreJson).mockImplementation((path, init) =>
        path === "/api/outside"
          ? Promise.reject(new Error("offline"))
          : handle(path, init),
      );
      if (loaded) await act(async () => listener?.refresh?.());
      else await render();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Outside temperature settings couldn’t be loaded",
      );
      expect(button("Try again").disabled).toBe(false);
      vi.mocked(coreJson).mockImplementation(handle);
      await act(async () => button("Try again").click());
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(picker().textContent).toContain("Weather");
    },
  );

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
