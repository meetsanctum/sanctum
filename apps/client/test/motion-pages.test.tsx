// @vitest-environment jsdom
import type { DeviceHistory, DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { CategoryPage, RoomPage, SidebarPlaces } from "../src/place-pages";
import { HomeStatus } from "../src/home-status";
import { useSectionEntities } from "../src/room-sections";
import { useDevices } from "../src/use-devices";
import {
  capability,
  climate,
  contactSensor,
  copyWithoutScreenReaderText,
  roomStatusSaid,
  motionSensor,
} from "./place-pages-fixtures";

// Opens a room's line as a list from its page's top bar.
const openStatus = vi.fn();

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// Motion sensors and light levels on the shell's places: a room's line,
// Security's page with its overview of motion and the home's status.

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
  zones: [],
  rooms: [
    { id: "office", name: "Office", floorId: null },
    { id: "hall", name: "Hall", floorId: null },
  ],
};

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let devices: DeviceInfo[];
// Each sensor's recorded changes, by its device: when, and whether it saw motion.
let recorded: Record<string, [number, boolean][]>;
// Devices whose history isn't kept.
let forgotten: Set<string>;
const openCategory = vi.fn();
const openRoom = vi.fn();

function historyOf(path: string): DeviceHistory {
  const query = new URLSearchParams(path.split("?")[1]);
  const device = query.get("device")!;
  return {
    device,
    capability: query.get("capability")!,
    kind: "motion",
    from: query.get("from")!,
    to: query.get("to")!,
    kept: !forgotten.has(device),
    states: (forgotten.has(device) ? [] : (recorded[device] ?? [])).map(
      ([at, motion]) => ({
        at: new Date(at).toISOString(),
        availability: "online",
        state: { motion },
      }),
    ),
  };
}

function Harness(props: {
  page: "room" | "category" | "status";
  id: string;
  restartingDriver?: string;
}) {
  const shown = useDevices(live);
  const { showAppWords } = shown;
  const { restartingDriver } = props;
  useEffect(() => {
    if (restartingDriver) {
      showAppWords(new Map([[restartingDriver, "restarting"]]));
    }
  }, [restartingDriver, showAppWords]);
  const entities = useSectionEntities(live, [], shown.fail);
  if (props.page === "status") {
    return (
      <>
        <HomeStatus
          devices={shown}
          apps={[]}
          openCategory={openCategory}
          openAttention={() => undefined}
          openMaintenance={() => undefined}
        />
        <nav>
          <SidebarPlaces devices={shown} current={null} open={() => {}} />
        </nav>
      </>
    );
  }
  return props.page === "room" ? (
    <RoomPage
      openStatus={openStatus}
      roomId={props.id}
      devices={shown}
      apps={[]}
      entities={entities}
      openDevice={() => {}}
      openThermostat={() => {}}
      back={() => {}}
    />
  ) : (
    <>
      <CategoryPage
        live={live}
        id={props.id}
        devices={shown}
        openDevice={() => {}}
        openRoom={openRoom}
        back={() => {}}
      />
      <nav>
        <SidebarPlaces
          devices={shown}
          current={{ page: "category", params: { id: props.id } }}
          open={() => {}}
        />
      </nav>
    </>
  );
}

async function show(
  page: "room" | "category" | "status",
  id = "",
  restartingDriver?: string,
) {
  await act(async () => {
    root.render(
      <Harness page={page} id={id} restartingDriver={restartingDriver} />,
    );
  });
  await act(async () => {
    live.refresh();
  });
  // Presence's overview reads its sensors' history once they are known.
  await act(async () => {});
}

const statusSaid = () => roomStatusSaid(container);
const headings = () =>
  [...container.querySelectorAll("section > h2")].map(
    (each) => each.textContent,
  );
const overviewRows = () =>
  [...container.querySelectorAll("li > button")].map(
    (each) => each.textContent,
  );
const statusTiles = () =>
  [
    ...container.querySelectorAll("section[aria-label='Home status'] button"),
  ].map((each) => copyWithoutScreenReaderText(each).textContent);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  live = createLiveFeed();
  devices = [];
  recorded = {};
  forgotten = new Set();
  openCategory.mockReset();
  openRoom.mockReset();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
    if (path.startsWith("/api/history/states")) return historyOf(path);
    return [];
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a room's line", () => {
  it("says its temperature first, then its motion and what is open, never its light level", async () => {
    devices = [
      motionSensor(
        "office",
        "office",
        { motion: true, minutesAgo: 1 },
        { temperature: 21, illuminance: 318 },
      ),
      climate("desk", "office", 21.5, 48),
      contactSensor("door", "Door", "office", true),
    ];
    await show("room", "office");

    // One button in the top bar, the temperature last in it, with no
    // thermostat of its own.
    expect(statusSaid()).toEqual([
      "Office: Temperature 21 to 21.5°, Motion Now, Contact Sensors 1 open",
    ]);
    const buttons = container.querySelectorAll(
      "[data-slot=room-status] > button",
    );
    expect(buttons).toHaveLength(1);
    const parts = [...buttons[0]!.children];
    expect(
      parts.map((part) => copyWithoutScreenReaderText(part).textContent),
    ).toEqual(["", "", "21\u00a0–\u00a021.5°"]);
    expect(parts[1]?.querySelector("svg")).not.toBeNull();
    // The footprints step while there is motion, in White.
    const steps = container.querySelector("[data-slot=room-status] .footsteps");
    expect(parts[0]).toBe(steps);
    expect(steps?.classList.contains("footsteps-walking")).toBe(true);
    expect(steps?.classList.contains("text-white/65")).toBe(false);
    // Its motion sensor under Security with the contact sensor, the desk's
    // readings under Environment.
    expect(headings()).toEqual(["Environment", "Security"]);
  });

  it("says how long ago the last of its sensors went quiet, offline ones left out", async () => {
    devices = [
      motionSensor(
        "hall",
        "office",
        { motion: false, minutesAgo: 12 },
        { illuminance: 40 },
      ),
      motionSensor(
        "stairs",
        "office",
        { motion: false, minutesAgo: 3 },
        { illuminance: 320 },
      ),
      motionSensor(
        "door",
        "office",
        { motion: true, minutesAgo: 1 },
        { illuminance: 5_000 },
        "offline",
      ),
    ];
    await show("room", "office");

    expect(statusSaid()).toEqual(["Office: Motion 3 min ago"]);
    // Still, at 65%, once there is none.
    const steps = container.querySelector("[data-slot=room-status] .footsteps");
    expect(steps?.classList.contains("footsteps-walking")).toBe(false);
    expect(steps?.classList.contains("text-white/65")).toBe(true);
  });

  it("moves on each minute, and leaves the line after ten", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-10-31T12:00:00Z"));
    devices = [
      motionSensor("hall", "office", { motion: false, minutesAgo: 8 }),
    ];
    await show("room", "office");
    expect(statusSaid()).toEqual(["Office: Motion 8 min ago"]);
    expect(container.textContent).toContain(
      "hall motion sensorQuiet for 8 min",
    );

    await act(async () => vi.advanceTimersByTime(2 * minute));

    expect(statusSaid()).toEqual(["Office: Motion 10 min ago"]);
    expect(container.textContent).toContain(
      "hall motion sensorQuiet for 10 min",
    );

    await act(async () => vi.advanceTimersByTime(minute));

    expect(statusSaid()).toBeNull();
    expect(container.textContent).toContain(
      "hall motion sensorQuiet for 11 min",
    );
  });
});

describe("Security's overview of motion", () => {
  const loose = (): DeviceInfo => ({
    ...motionSensor("loose", null, null),
    capabilities: [
      capability(
        "occupancy",
        "motion",
        {
          sensitivity: null,
          clearAfter: null,
          indicator: false,
        },
        null,
      ),
    ],
  });

  it("follows Security's cards with each room's last 24 hours of motion, above its sensors by room", async () => {
    devices = [
      motionSensor(
        "office",
        "office",
        { motion: true, minutesAgo: 1 },
        { temperature: 21 },
      ),
      motionSensor("hall", "hall", { motion: false, minutesAgo: 30 }),
      contactSensor("door", "Door", "office", true),
      loose(),
    ];
    await show("category", "security");

    expect(container.querySelector("h1")?.textContent).toBe("Security");
    // Nothing under its name: the cards say what is open, the overview
    // where there is motion.
    expect(container.querySelector("header p")).toBeNull();
    const summary = container.querySelector(
      'ul[aria-label="Security summary"]',
    )!;
    const overview = container.querySelector("h2")!;
    expect(summary.textContent).toBe("Contact Sensors, 1 open");
    expect(overview.textContent).toBe("Motion in the last 24 hours");
    expect(
      summary.compareDocumentPosition(overview) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // A sensor in no room has no row, only its tile.
    expect(overviewRows()).toEqual([
      "OfficeMotion now",
      "HallQuiet for 30 min",
    ]);
    expect(headings()).toEqual(["Office", "Hall", "No room"]);
    expect(
      [...container.querySelectorAll("nav button")].map(
        (each) => each.textContent,
      ),
    ).toEqual([
      "Environment21°",
      "Security1 open",
      "Office",
      "Hall",
      "No room",
    ]);
  });

  it("leaves out rooms without a motion sensor", async () => {
    devices = [
      climate("desk", "office", 21.5, 48),
      motionSensor("hall", "hall", { motion: false, minutesAgo: 30 }),
    ];
    await show("category", "security");
    expect(overviewRows()).toEqual(["HallQuiet for 30 min"]);
  });

  it("runs the overview timers only while a sensor is assigned to a room", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const sensor = loose();
    devices = [sensor];
    await show("category", "security");
    expect(overviewRows()).toEqual([]);
    // The motion tile has its own clock, even without an overview.
    expect(vi.getTimerCount()).toBe(1);

    devices = [{ ...sensor, roomId: "hall" }];
    await act(async () => live.refresh());
    expect(overviewRows()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(3);

    devices = [sensor];
    await act(async () => live.refresh());
    expect(overviewRows()).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("pauses the overview chart clock while hidden and catches up on show", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12, 17));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const showWindow = (state: DocumentVisibilityState) =>
      act(async () => {
        visibility.mockReturnValue(state);
        document.dispatchEvent(new Event("visibilitychange"));
      });
    devices = [motionSensor("hall", "hall", { motion: false, minutesAgo: 30 })];
    await show("category", "security");
    const tick = () =>
      container.querySelector<HTMLElement>(
        'section[aria-labelledby] div[aria-hidden="true"] > span[style*="left"]',
      )!.style.left;
    const beforeHiding = tick();
    const history = vi.mocked(coreJson);
    history.mockClear();
    history.mockImplementation(() => new Promise(() => {}));

    await showWindow("hidden");
    await act(async () => vi.advanceTimersByTime(6 * minute));
    expect(tick()).toBe(beforeHiding);
    expect(history).not.toHaveBeenCalled();

    await showWindow("visible");
    expect(tick()).not.toBe(beforeHiding);
    expect(history).toHaveBeenCalledOnce();
    expect(history).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/history\/states\?/),
    );
  });

  it("measures the times when rooms arrive after the page mounts", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
    devices = [motionSensor("hall", "hall", { motion: false, minutesAgo: 30 })];
    await show("category", "security");

    const ticks = container.querySelector<HTMLElement>(
      "section[aria-labelledby] [aria-hidden='true']",
    )!;
    expect(ticks.textContent).toContain("Now");
    expect(ticks.style.width).toBe("480px");
  });

  it("leaves a sensor's band empty when its history is not kept", async () => {
    const request = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) =>
      path.startsWith("/api/history/states")
        ? { ...historyOf(path), kept: false }
        : request(path, init),
    );
    devices = [motionSensor("hall", "hall", { motion: true, minutesAgo: 120 })];
    await show("category", "security");

    expect(overviewRows()).toEqual(["HallMotion now"]);
    expect(container.querySelectorAll("li > button rect")).toHaveLength(0);
  });

  it("shows live motion while its history request is still pending", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    recorded = { hall: [[Date.now() - 60 * minute, false]] };
    devices = [motionSensor("hall", "hall", { motion: false, minutesAgo: 60 })];
    await show("category", "security");
    vi.mocked(coreJson).mockImplementation(() => new Promise(() => {}));
    vi.setSystemTime(Date.now() + 30_000);
    const moving = motionSensor("hall", "hall", {
      motion: true,
      minutesAgo: 10 / 60,
    });
    await act(async () => {
      live.publish({ type: "device", id: moving.id, device: moving });
    });

    expect(
      container.querySelector("li > button")?.getAttribute("aria-label"),
    ).toBe("Hall, Motion now. Under a minute of motion, this time since 12:00");
  });

  it("keeps live offline and recovery spans when history cannot be refreshed", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    const moving = motionSensor("hall", "hall", {
      motion: true,
      minutesAgo: 10,
    });
    recorded = { hall: [[Date.now() - 10 * minute, true]] };
    devices = [moving];
    await show("category", "security");
    vi.mocked(coreJson).mockRejectedValue(new Error("History unavailable"));
    await act(async () => vi.advanceTimersByTime(minute));
    await act(async () => {
      live.publish({
        type: "device",
        id: moving.id,
        device: { ...moving, availability: "offline" },
      });
    });
    await act(async () => vi.advanceTimersByTime(minute));
    expect(
      container.querySelector("li > button")?.getAttribute("aria-label"),
    ).toBe("Hall, Offline. 11 min of motion, the last at 12:01");

    await act(async () => vi.advanceTimersByTime(minute));
    await act(async () => {
      live.publish({ type: "device", id: moving.id, device: moving });
    });
    await act(async () => vi.advanceTimersByTime(minute));
    expect(
      container.querySelector("li > button")?.getAttribute("aria-label"),
    ).toBe("Hall, Motion now. 12 min of motion, this time since 12:03");
  });

  it("shows each room's history without waiting for another room's request", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    recorded = {
      hall: [
        [Date.now() - 60 * minute, true],
        [Date.now() - 30 * minute, false],
      ],
    };
    devices = [
      motionSensor("office", "office", { motion: false, minutesAgo: 60 }),
      motionSensor("hall", "hall", { motion: false, minutesAgo: 30 }),
    ];
    const request = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation((path, init) =>
      path.startsWith("/api/history/states?device=office&")
        ? new Promise(() => {})
        : request(path, init),
    );
    await show("category", "security");

    expect(
      container.querySelectorAll("li > button")[1]?.getAttribute("aria-label"),
    ).toBe("Hall, Quiet for 30 min. 30 min of motion, the last at 11:30");
  });

  it("keeps the newer history when periodic responses arrive out of order", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    devices = [motionSensor("hall", "hall", { motion: false, minutesAgo: 60 })];
    await show("category", "security");
    let answerOlder!: (history: DeviceHistory) => void;
    let answerNewer!: (history: DeviceHistory) => void;
    const older = historyOf("?device=hall&capability=occupancy");
    const newer: DeviceHistory = {
      ...older,
      states: [
        {
          at: new Date(Date.now() - 60 * minute).toISOString(),
          availability: "online",
          state: { motion: true },
        },
        {
          at: new Date(Date.now() - 30 * minute).toISOString(),
          availability: "online",
          state: { motion: false },
        },
      ],
    };
    vi.mocked(coreJson)
      .mockImplementationOnce(
        () => new Promise<DeviceHistory>((resolve) => (answerOlder = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise<DeviceHistory>((resolve) => (answerNewer = resolve)),
      );
    await act(async () => vi.advanceTimersByTime(5 * minute));
    await act(async () => vi.advanceTimersByTime(5 * minute));
    await act(async () => answerNewer(newer));
    expect(
      container.querySelector("li > button")?.getAttribute("aria-label"),
    ).toContain("30 min of motion, the last at 11:30");
    await act(async () => answerOlder(older));
    expect(
      container.querySelector("li > button")?.getAttribute("aria-label"),
    ).toContain("30 min of motion, the last at 11:30");
  });

  it("refreshes every sensor each five minutes while another sensor changes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    devices = [
      motionSensor("office", "office", { motion: false, minutesAgo: 60 }),
      motionSensor("hall", "hall", { motion: false, minutesAgo: 60 }),
    ];
    await show("category", "security");
    vi.mocked(coreJson).mockClear();
    await act(async () => vi.advanceTimersByTime(4 * minute));
    const moving = motionSensor("office", "office", {
      motion: true,
      minutesAgo: 0,
    });
    await act(async () => {
      live.publish({ type: "device", id: moving.id, device: moving });
    });
    await act(async () => vi.advanceTimersByTime(minute));

    expect(
      vi
        .mocked(coreJson)
        .mock.calls.some(([path]) =>
          path.startsWith("/api/history/states?device=hall&"),
        ),
    ).toBe(true);
  });

  it("reads a sensor's history again as someone chooses to keep it or not", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(2026, 9, 31, 12));
    recorded = {
      hall: [
        [Date.now() - 60 * minute, true],
        [Date.now() - 30 * minute, false],
      ],
    };
    devices = [
      motionSensor("office", "office", { motion: false, minutesAgo: 60 }),
      motionSensor("hall", "hall", { motion: false, minutesAgo: 30 }),
    ];
    await show("category", "security");
    const hall = () =>
      container.querySelectorAll("li > button")[1]?.getAttribute("aria-label");
    const reads = (device: string) =>
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) =>
          path.startsWith(`/api/history/states?device=${device}&`),
        ).length;
    expect(hall()).toContain("30 min of motion");
    vi.mocked(coreJson).mockClear();

    forgotten.add("hall");
    await act(async () => {
      live.publish({ type: "history.kept", device: "hall", kept: false });
    });
    expect(hall()).not.toContain("30 min of motion");
    expect([reads("hall"), reads("office")]).toEqual([1, 0]);

    forgotten.delete("hall");
    await act(async () => {
      live.publish({ type: "history.kept", device: "hall", kept: true });
    });
    expect(hall()).toContain("30 min of motion");
    expect([reads("hall"), reads("office")]).toEqual([2, 0]);

    await act(async () => {
      live.publish({ type: "history.kept", device: "elsewhere", kept: false });
    });
    expect(vi.mocked(coreJson)).toHaveBeenCalledTimes(2);
  });

  it("draws a room's day from all its sensors, and a row opens its room", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const today = (hours: number, minutes = 0) =>
      new Date(2026, 9, 31, hours, minutes).getTime();
    vi.setSystemTime(today(15));
    recorded = {
      door: [
        [today(9), true],
        [today(10), false],
      ],
      desk: [
        [today(10, 30), true],
        [today(11), false],
      ],
    };
    devices = [
      motionSensor("door", "office", { motion: false, minutesAgo: 300 }),
      motionSensor("desk", "office", { motion: false, minutesAgo: 240 }),
    ];
    await show("category", "security");

    const row = container.querySelector<HTMLButtonElement>("li > button")!;
    expect(row.getAttribute("aria-label")).toBe(
      "Office, Quiet since 11:00. 1 h 30 min of motion, the last at 11:00",
    );
    await act(async () => row.click());
    expect(openRoom).toHaveBeenCalledWith("office");
  });

  it("says what its sensors say while none of them answers", async () => {
    devices = [
      motionSensor(
        "hall",
        "hall",
        { motion: true, minutesAgo: 2 },
        {},
        "offline",
      ),
    ];
    await show("category", "security");
    expect(overviewRows()).toEqual(["HallOffline"]);
  });
});

describe("the Environment category", () => {
  it("leaves the light level out of Environment's cards", async () => {
    devices = [
      motionSensor("office", "office", null, {
        temperature: 21,
        illuminance: 320,
      }),
      climate("desk", "hall", 19.5, 58),
    ];
    await show("category", "environment");
    // A card for the temperature and one for the humidity, none for the
    // light level.
    const cards = [
      ...container.querySelectorAll(
        "ul[aria-label='Environment summary'] > li",
      ),
    ].map((card) =>
      [...card.querySelectorAll(":scope > span > span:not(.sr-only)")].map(
        (line) => line.textContent,
      ),
    );
    expect(cards).toEqual([
      ["Temperature", "19.5\u00a0–\u00a021°"],
      ["Humidity", "58%"],
    ]);
  });
});

describe("the home's status", () => {
  const sidebar = () =>
    [...container.querySelectorAll("nav button")]
      .map((each) => each.textContent)
      .filter((each) => !["Office", "Hall", "No room"].includes(each ?? ""));

  it("says nothing of motion: a home with only motion sensors has no Security tile, and its sidebar entry no words", async () => {
    devices = [
      motionSensor(
        "office",
        "office",
        { motion: true, minutesAgo: 1 },
        { temperature: 21, illuminance: 900 },
      ),
      motionSensor("hall", "hall", { motion: true, minutesAgo: 2 }),
    ];
    await show("status");

    expect(statusTiles()).toEqual(["Environment21°"]);
    expect(sidebar()).toEqual(["Environment21°", "Security"]);
  });

  it("counts only what is open once the home has contact sensors, and opens Security", async () => {
    devices = [
      motionSensor("hall", "hall", { motion: true, minutesAgo: 1 }),
      contactSensor("door", "Door", "office", true),
    ];
    await show("status");
    expect(statusTiles()).toEqual(["Security1 open"]);
    expect(sidebar()).toEqual(["Security1 open"]);
    const tile = container.querySelector<HTMLButtonElement>(
      "button[aria-label='Security, 1 open']",
    )!;
    await act(async () => tile.click());
    expect(openCategory).toHaveBeenCalledWith("security");

    // All closed, Home's tile says so and the sidebar says nothing, whatever
    // the motion.
    devices = [
      motionSensor("hall", "hall", { motion: true, minutesAgo: 1 }),
      contactSensor("door", "Door", "office", false),
    ];
    await show("status");
    expect(statusTiles()).toEqual(["SecurityAll closed"]);
    expect(sidebar()).toEqual(["Security"]);
  });

  it("leaves a motion sensor that doesn't answer to the attention tile", async () => {
    devices = [
      motionSensor(
        "hall",
        "hall",
        { motion: true, minutesAgo: 2 },
        {},
        "offline",
      ),
    ];
    await show("status");
    expect(statusTiles()).toEqual(["hall motion sensorOffline"]);
    expect(sidebar()).toEqual(["Security"]);
  });

  it("shows when the contact driver is restarting even while motion sensors answer", async () => {
    const driver = "sanctum.example";
    devices = [
      motionSensor("hall", "hall", { motion: true, minutesAgo: 1 }),
      { ...contactSensor("door", "Door", "office", true), driver },
    ];
    await show("status", "", driver);

    expect(statusTiles()).toContain("SecurityRestarting");
    expect(sidebar()).toEqual(["SecurityRestarting"]);
  });

  it("never ranges the light level across the home", async () => {
    devices = [motionSensor("hall", "hall", null, { illuminance: 40 })];
    await show("status");
    expect(statusTiles()).toEqual(["EnvironmentNo readings"]);
  });
});
