// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceCycleSettings,
  DeviceInfo,
  Places,
} from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { cycleChoices } from "../src/cycle-settings";
import { DeviceSettings } from "../src/device-settings";

// A washing machine's Running and finished settings: their row on the
// Running and Finished card of a device's Settings, dimmed with why where
// its plug can't tell, and the dialog that sends each change at once.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const minute = 60_000;

const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [{ id: "bathroom", name: "Bathroom", floorId: null }],
  zones: [],
};

const capability = (
  id: string,
  kind: "switch" | "power",
  state: object,
): CapabilityInfo =>
  ({
    id,
    kind,
    features: kind === "power" ? { energy: false } : {},
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  }) as CapabilityInfo;

const defaults: DeviceCycleSettings = {
  startWatts: 10,
  finishWatts: 5,
  finishForMs: 5 * minute,
  learnt: false,
  own: {},
};

function washer(
  cycleSettings: DeviceCycleSettings | null = defaults,
  measures = true,
): DeviceInfo {
  return {
    id: "washer",
    name: "Bathroom Washing Machine",
    driverName: "Washer plug",
    type: "washing-machine",
    shownAs: "washing-machine",
    ownType: "plug",
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId: "bathroom",
    availability: "online",
    lastSeenAt: null,
    firmware: null,
    probe: true,
    identify: false,
    battery: null,
    batteryLow: null,
    leftAt: null,
    problem: null,
    ...(cycleSettings && { cycleSettings }),
    capabilities: [
      capability("power", "switch", { on: true }),
      ...(measures ? [capability("meter", "power", { power: 3 })] : []),
    ],
  };
}

describe("a machine's choices", () => {
  it("keep a running line over its finished line, and the one it has", () => {
    expect(cycleChoices("startWatts", defaults)).toEqual([
      6, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100,
    ]);
    expect(cycleChoices("finishWatts", defaults)).toEqual([2, 3, 4, 5, 6, 8]);
    expect(
      cycleChoices("finishWatts", { ...defaults, finishWatts: 7 }),
    ).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(cycleChoices("finishForMs", defaults)).toEqual(
      [1, 2, 3, 5, 10, 15, 20, 30, 45, 60].map((each) => each * minute),
    );
  });
});

describe("a device's Running and finished", () => {
  let root: Root;
  let container: HTMLDivElement;
  let devices: DeviceInfo[];
  let requests: { path: string; json?: unknown }[];
  let answers: Record<string, () => unknown>;
  const live = createLiveFeed();

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    devices = [washer()];
    requests = [];
    answers = {};
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      requests.push({ path, json: init.json });
      if (answers[path]) return answers[path]();
      if (path.startsWith("/api/activity?"))
        return { entries: [], more: false };
      switch (path) {
        case "/api/devices":
          return devices;
        case "/api/places":
          return places;
        case "/api/places/home":
          return { name: "Home", timeZone: null, coordinates: null };
        case "/api/history/devices":
          return devices.map((each) => ({ device: each.id, kept: true }));
        case "/api/auth/clients":
        case "/api/people":
        case "/api/entities":
          return [];
        default:
          return {};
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
  });

  // A device's Settings, the last page of its detail, with the devices the
  // detail has, which take a change's answer and the live feed's messages.
  function Host() {
    const [shown, setShown] = useState(devices);
    useEffect(
      () =>
        live.subscribe({
          message(message) {
            if (message.type !== "device") return;
            const { id, device } = message;
            setShown((current) =>
              device
                ? current.map((each) => (each.id === id ? device : each))
                : current.filter((each) => each.id !== id),
            );
          },
        }),
      [],
    );
    const device = shown[0];
    if (!device) return null;
    return (
      <DeviceSettings
        device={device}
        devices={shown}
        rooms={places.rooms}
        appName="Zigbee"
        onChanged={(changed) =>
          setShown((current) =>
            current.map((each) => (each.id === changed.id ? changed : each)),
          )
        }
        onRemoved={() => undefined}
      />
    );
  }

  async function show() {
    await act(async () => root.render(<Host />));
  }

  const press = (element: HTMLElement) =>
    act(async () =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );

  const row = () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find((each) =>
      each.textContent?.startsWith("Running and finished"),
    );

  async function openSettings() {
    await act(async () => row()!.click());
    return dialog();
  }

  const dialog = () => document.querySelector<HTMLElement>("[role=dialog]")!;
  const buttons = () => [...dialog().querySelectorAll("button")];
  const button = (text: string) =>
    buttons().find((each) => each.textContent === text);
  // A setting's choice, picked from its list.
  async function pick(value: string, choice: string) {
    await press(button(value)!);
    const item = [
      ...document.querySelectorAll<HTMLElement>("[role=menuitemradio]"),
    ].find((each) => each.textContent === choice)!;
    await act(async () => item.click());
  }

  it("is on a machine's Running and Finished card", async () => {
    await show();
    expect(
      [...container.querySelectorAll("h3")].map((each) => each.textContent),
    ).toContain("Running and Finished");
    expect(row()!.textContent).toBe("Running and finished");
    expect(row()!.disabled).toBe(false);
  });

  it("dims it, with why, for a plug that doesn't measure", async () => {
    devices = [washer(null, false)];
    await show();
    const dimmed = row()!;
    expect(dimmed.textContent).toBe(
      "Running and finishedIt doesn't measure power",
    );
    expect(dimmed.disabled).toBe(true);
  });

  it("says what it draws now, sends each change at once, and offers its defaults once one is its own", async () => {
    await show();
    await openSettings();
    expect(dialog().textContent).toContain(
      "When Bathroom Washing Machine counts as running and as finished. It draws 3 W now.",
    );
    expect(
      buttons()
        .map((each) => each.textContent)
        .filter((each) => /W$|min$/.test(each ?? "")),
    ).toEqual(["10 W", "5 W", "5 min"]);
    expect(button("Use defaults")).toBeUndefined();

    const changed = washer({
      ...defaults,
      finishForMs: 10 * minute,
      own: { finishForMs: 10 * minute },
    });
    answers["/api/devices/cycle-settings"] = () => changed;
    await pick("5 min", "10 min");
    expect(requests.at(-1)).toEqual({
      path: "/api/devices/cycle-settings",
      json: { id: "washer", finishForMs: 10 * minute },
    });
    expect(button("10 min")).toBeDefined();
    expect(dialog().querySelector("[role=status]")!.textContent).toBe(
      "Finished after is 10 min",
    );

    answers["/api/devices/cycle-settings"] = () => washer();
    await act(async () => button("Use defaults")!.click());
    expect(requests.at(-1)).toEqual({
      path: "/api/devices/cycle-settings",
      json: {
        id: "washer",
        startWatts: null,
        finishWatts: null,
        finishForMs: null,
      },
    });
    expect(button("5 min")).toBeDefined();
    expect(button("Use defaults")).toBeUndefined();
  });

  it("puts back one the core didn't take, with why", async () => {
    await show();
    await openSettings();
    answers["/api/devices/cycle-settings"] = () => {
      throw new CoreError(500, "internal");
    };
    await pick("10 W", "20 W");
    expect(button("10 W")).toBeDefined();
    expect(dialog().textContent).toContain(
      "Sanctum ran into a problem. Try again.",
    );
  });

  it.each([
    [false, 4, 3, { startWatts: 4 }],
    [true, 10, 9, {}],
  ])(
    "describes whether its finished line is learnt: %s",
    async (learnt, startWatts, finishWatts, own) => {
      devices = [washer({ ...defaults, learnt, startWatts, finishWatts, own })];
      await show();
      await openSettings();
      const hint = document.getElementById(
        button(`${finishWatts} W`)!.getAttribute("aria-describedby")!,
      )!;
      expect(hint.textContent).toBe(
        learnt
          ? "Set a little above what it draws while idle."
          : "Keep it above what it draws while idle.",
      );
    },
  );

  it("replaces an ignored own finished line with the shown choice", async () => {
    devices = [washer({ ...defaults, own: { finishWatts: 40 } })];
    await show();
    await openSettings();
    answers["/api/devices/cycle-settings"] = () =>
      washer({ ...defaults, own: { finishWatts: 5 } });
    await pick("5 W", "5 W");
    expect(requests.at(-1)).toEqual({
      path: "/api/devices/cycle-settings",
      json: { id: "washer", finishWatts: 5 },
    });
  });

  it("keeps each setting pending and explains a failure while another saves", async () => {
    await show();
    await openSettings();
    let refuse!: (error: unknown) => void;
    let accept!: (device: DeviceInfo) => void;
    const first = new Promise<DeviceInfo>((_resolve, reject) => {
      refuse = reject;
    });
    const second = new Promise<DeviceInfo>((resolve) => {
      accept = resolve;
    });
    answers["/api/devices/cycle-settings"] = () => first;
    await pick("10 W", "20 W");
    answers["/api/devices/cycle-settings"] = () => second;
    await pick("5 min", "10 min");
    expect(button("20 W")).toBeDefined();
    expect(button("10 min")).toBeDefined();
    await act(async () => refuse(new CoreError(500, "internal")));
    expect(button("10 W")).toBeDefined();
    expect(button("10 min")).toBeDefined();
    expect(dialog().textContent).toContain(
      "Sanctum ran into a problem. Try again.",
    );
    await act(async () =>
      accept(
        washer({
          ...defaults,
          finishForMs: 10 * minute,
          own: { finishForMs: 10 * minute },
        }),
      ),
    );
    expect(button("10 min")).toBeDefined();
    expect(dialog().textContent).toContain(
      "Sanctum ran into a problem. Try again.",
    );
  });

  it("retains newer live settings after an older save response", async () => {
    await show();
    await openSettings();
    let accept!: (device: DeviceInfo) => void;
    answers["/api/devices/cycle-settings"] = () =>
      new Promise<DeviceInfo>((resolve) => {
        accept = resolve;
      });
    await pick("5 min", "10 min");
    const newer = washer({
      ...defaults,
      finishForMs: 15 * minute,
      own: { finishForMs: 15 * minute },
    });
    await act(async () =>
      live.publish({ type: "device", id: newer.id, device: newer }),
    );
    await act(async () =>
      accept(
        washer({
          ...defaults,
          finishForMs: 10 * minute,
          own: { finishForMs: 10 * minute },
        }),
      ),
    );
    expect(button("15 min")).toBeDefined();
    expect(button("10 min")).toBeUndefined();
  });
});
