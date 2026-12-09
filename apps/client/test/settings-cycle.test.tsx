// @vitest-environment jsdom
import type {
  AppInfo,
  CapabilityInfo,
  DeviceCycleSettings,
  DeviceInfo,
  Places,
} from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { cycleChoices } from "../src/cycle-settings";
import { SettingsPage } from "../src/settings";
import { unknownHome } from "./home-fixtures";

// A washing machine's Running and finished settings in Settings → Devices:
// its place in the device's menu, dimmed with why where its plug can't tell,
// and the dialog that sends each change at once.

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

describe("Settings → Devices' Running and finished", () => {
  let root: Root;
  let container: HTMLDivElement;
  let devices: DeviceInfo[];
  let requests: { path: string; json?: unknown }[];
  let answers: Record<string, () => unknown>;
  const live = createLiveFeed();
  const zigbee: AppInfo = {
    id: "sanctum.zigbee",
    name: "Zigbee",
    version: "0.3.0",
    icon: { glyph: "radio-tower", color: "graphite" },
    pages: ["main"],
    permissions: ["devices.register"],
    requests: [],
    state: "running",
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  };
  const me = {
    client: {
      id: "macbook",
      name: "Maya's MacBook",
      kind: "personal",
      platform: "macos",
      personId: "maya",
      createdAt: "2026-10-26T12:00:00Z",
      lastSeenAt: "2026-10-28T11:59:30Z",
      current: true,
    },
    person: { id: "maya", name: "Maya", avatar: null, colour: "#c5cdac" },
  } as Me;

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

  async function show() {
    await act(async () =>
      root.render(
        <SettingsPage
          page="device-group"
          params={{ id: "switches" }}
          open={() => undefined}
          back={() => undefined}
          apps={[zigbee]}
          me={me}
          core={{ state: "online", version: "1.2.3" } as never}
          live={live}
          devices={{ devices: [], places: undefined }}
          home={unknownHome}
          onUpdating={() => undefined}
        />,
      ),
    );
  }

  const press = (element: HTMLElement) =>
    act(async () =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );

  async function menuItems() {
    await press(
      document.querySelector<HTMLButtonElement>(
        'button[aria-label="Bathroom Washing Machine: more"]',
      )!,
    );
    return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
  }

  async function openSettings() {
    const item = (await menuItems()).find((each) =>
      each.textContent?.startsWith("Running and finished"),
    )!;
    await act(async () => item.click());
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

  it("is in a machine's menu", async () => {
    await show();
    const item = (await menuItems()).find((each) =>
      each.textContent?.startsWith("Running and finished"),
    )!;
    expect(item.textContent).toBe("Running and finished…");
    expect(item.getAttribute("aria-disabled")).toBeNull();
  });

  it("dims it, with why, for a plug that doesn't measure", async () => {
    devices = [washer(null, false)];
    await show();
    const dimmed = (await menuItems()).find((each) =>
      each.textContent?.startsWith("Running and finished"),
    )!;
    expect(dimmed.textContent).toBe(
      "Running and finished…It doesn't measure power",
    );
    expect(dimmed.getAttribute("aria-disabled")).toBe("true");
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
