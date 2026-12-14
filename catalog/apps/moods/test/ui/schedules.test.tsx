// @vitest-environment jsdom
import type { DeviceInfo, LightState, Places } from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  AppScope,
  HomeTimeZoneProvider,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Mood } from "../../src/ui/mood-draft";
import { MainPage } from "../../src/ui/pages";
import { RoomMoodsPage } from "../../src/ui/room-moods";
import { ScheduledMoodPage } from "../../src/ui/scheduled-editor";
import type { RoomSchedule } from "../../src/ui/schedules";
import { MoodsProvider } from "../../src/ui/state";
import { fakeClient } from "./support";

// A room's schedule and how its lights turn on, on Moods' page for the
// room, the editor of a scheduled mood, and Moods' main page with every
// room. It is 15:20 on 30 October, in UTC, the home's time zone, and the
// device is in Los Angeles, so a time still worked out in its zone fails.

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
    { id: "kitchen", name: "Kitchen", floorId: null },
  ],
};

function lightDevice(id: string, name: string, state: LightState): DeviceInfo {
  return {
    id,
    name,
    driverName: name,
    type: "light",
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId: "office",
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
    capabilities: [
      {
        id: "light",
        kind: "light",
        features: { brightness: true, colorTemperature: null, color: false },
        state,
        observed: state,
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt: null,
        readingError: false,
      },
    ],
  };
}

const mood = (id: string, name: string, icon: Mood["icon"]): Mood => ({
  id,
  roomId: "office",
  name,
  icon,
  smart: null,
  lights: [{ device: "lamp", capability: "light", state: { on: true } }],
});
const morning = mood("morning", "Morning", "sunrise");
const focus = mood("focus", "Focus", "briefcase");
const library: Mood = {
  ...mood("library", "Library", "book-open"),
  lights: [
    {
      device: "lamp",
      capability: "light",
      state: { on: true, brightness: 10, colorTemperature: 400 },
    },
  ],
};
const evening = mood("evening", "Evening", "sunset");
const night: Mood = {
  ...mood("night", "Night", "moon"),
  lights: [
    {
      device: "lamp",
      capability: "light",
      state: { on: true, brightness: 80, colorTemperature: 200 },
    },
  ],
};

let root: Root;
let container: HTMLDivElement;
let client: ReturnType<typeof fakeClient>;
let schedule: RoomSchedule;
let noMoods = false;
const open = vi.fn();
const back = vi.fn();

function answer(action: string, input: Record<string, unknown>) {
  switch (action) {
    case "moods.moods":
      return Promise.resolve(
        noMoods ? [] : [morning, focus, library, evening, night],
      );
    case "moods.schedules":
      return Promise.resolve([
        schedule,
        { ...schedule, roomId: "kitchen", scheduled: [] },
      ]);
    case "moods.motion":
      return Promise.resolve([]);
    case "moods.setTurnOn":
      schedule = {
        ...schedule,
        turnOn: input.turnOn as RoomSchedule["turnOn"],
      };
      return Promise.resolve(schedule);
    case "moods.scheduleMood":
    case "moods.unscheduleMood":
      return Promise.resolve(schedule);
    default:
      return Promise.resolve({ switched: 1, failed: [] });
  }
}

async function show(
  Page: ComponentType<PageProps>,
  params: PageProps["params"],
  hourCycle: HourCycle = "24h",
) {
  client = fakeClient();
  client.devices.mockResolvedValue([
    lightDevice("lamp", "Lamp", { on: true, brightness: 40 }),
    lightDevice("desk", "Desk", { on: false, brightness: 70 }),
  ]);
  client.places.mockResolvedValue(places);
  client.call.mockImplementation(answer);
  await act(async () => {
    root.render(
      <HomeTimeZoneProvider
        timeZone={places.home.timeZone}
        hourCycle={hourCycle}
      >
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
        </AppScope>
      </HomeTimeZoneProvider>,
    );
  });
}

const buttons = () => [...container.querySelectorAll("button")];
const inAlert = (text: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((each) => each.textContent === text);
const row = (text: string) =>
  buttons().find((each) => each.textContent?.startsWith(text));
// A row of the Schedule section, apart from the moods' tiles above it.
const scheduleRow = (text: string) =>
  [
    ...container.querySelectorAll(
      'section[aria-labelledby="schedule-heading"] button',
    ),
  ].find((each) => each.textContent?.startsWith(text)) as
    HTMLButtonElement | undefined;

async function press(found: HTMLElement | undefined) {
  if (!found) throw new Error("No such button");
  await act(async () => {
    found.click();
  });
}

const calls = (action: string) =>
  client.call.mock.calls
    .filter(([id]) => id === action)
    .map(([, input]) => input);

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  noMoods = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("TZ", "America/Los_Angeles");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-30T15:20:00Z"));
  schedule = {
    roomId: "office",
    scheduled: [
      { id: "s1", roomId: "office", moodId: "morning", start: 390, end: 540 },
      { id: "s2", roomId: "office", moodId: "focus", start: 540, end: 1020 },
      { id: "s3", roomId: "office", moodId: "evening", start: 1110, end: 1320 },
      { id: "s4", roomId: "office", moodId: "night", start: 1320, end: 390 },
    ],
    turnOn: "followSchedule",
    snapshot: {
      takenAt: "2026-10-29T23:10:00.000Z",
      lights: [
        { device: "desk", capability: "light" },
        { device: "lamp", capability: "light" },
      ],
    },
  };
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a room's schedule", () => {
  it("shows the day and each scheduled mood, the one holding now marked", async () => {
    await show(RoomMoodsPage, { placeId: "office" });

    const day = container.querySelector('[role="img"]');
    expect(day?.getAttribute("aria-label")).toBe(
      "Morning 06:30 to 09:00, Focus 09:00 to 17:00, Evening 18:30 to 22:00, Night 22:00 to 06:30, overnight. Now 15:20.",
    );
    expect(scheduleRow("Focus")?.textContent).toBe("Focus09:00 to 17:00Now");
    expect(scheduleRow("Night")?.textContent).toBe(
      "Night22:00 to 06:30, overnight",
    );
    expect(row("Schedule a mood")?.textContent).toBe(
      "Schedule a mood17:00 to 18:00 is free",
    );
  });

  it("writes the day's times as the home does, with 12 hours", async () => {
    await show(RoomMoodsPage, { placeId: "office" }, "12h");

    const day = container.querySelector('[role="img"]');
    expect(day?.getAttribute("aria-label")).toBe(
      "Morning 6:30 AM to 9:00 AM, Focus 9:00 AM to 5:00 PM, Evening 6:30 PM to 10:00 PM, Night 10:00 PM to 6:30 AM, overnight. Now 3:20 PM.",
    );
    expect(
      [...(day?.nextElementSibling?.children ?? [])].map(
        (tick) => tick.textContent,
      ),
    ).toEqual(["12:00 AM", "6:00 AM", "12:00 PM", "6:00 PM", "12:00 AM"]);
  });

  it("shows when a full-day mood ends in 12-hour time", async () => {
    schedule.scheduled = [
      { id: "s2", roomId: "office", moodId: "focus", start: 0, end: 1440 },
    ];
    await show(RoomMoodsPage, { placeId: "office" }, "12h");

    expect(scheduleRow("Focus")?.textContent).toBe(
      "Focus12:00 AM to 12:00 AM, next dayNow",
    );
    expect(
      container.querySelector('[role="img"]')?.getAttribute("aria-label"),
    ).toBe("Focus 12:00 AM to 12:00 AM, next day. Now 3:20 PM.");
  });

  it("opens a scheduled mood, or a new one, in the editor", async () => {
    await show(RoomMoodsPage, { placeId: "office" });

    await press(scheduleRow("Evening"));
    expect(open).toHaveBeenLastCalledWith("scheduled", {
      room: "office",
      id: "s3",
    });
    await press(row("Schedule a mood"));
    expect(open).toHaveBeenLastCalledWith("scheduled", { room: "office" });
  });
});

describe("turning a room's lights on", () => {
  const said = () =>
    container.querySelector('[aria-live="polite"]')?.textContent;

  it("says the scheduled mood comes on while one holds", async () => {
    await show(RoomMoodsPage, { placeId: "office" });

    const chosen = container.querySelector(
      '[role="radio"][aria-checked="true"]',
    );
    expect(chosen?.textContent).toContain("Follow the schedule");
    expect(said()).toBe("Turning the lights on now brings Focus, until 17:00.");
  });

  it("says which lights come back as they were, and since when", async () => {
    schedule = { ...schedule, turnOn: "asTheyWere" };
    await show(RoomMoodsPage, { placeId: "office" });

    expect(said()).toBe(
      "Turning the lights on now brings back Desk and Lamp as they were at 23:10 yesterday.",
    );
  });

  it("says since when in the home's hours", async () => {
    schedule = { ...schedule, turnOn: "asTheyWere" };
    await show(RoomMoodsPage, { placeId: "office" }, "12h");

    expect(said()).toBe(
      "Turning the lights on now brings back Desk and Lamp as they were at 11:10 PM yesterday.",
    );
  });

  it("says the lights that were on come back where nothing is scheduled now", async () => {
    vi.setSystemTime(new Date("2026-10-30T17:40:00Z"));
    await show(RoomMoodsPage, { placeId: "office" });

    expect(said()).toBe(
      "Turning the lights on now brings back Desk and Lamp, the lights that were on at 23:10 yesterday.",
    );
  });
});

describe("a scheduled mood's editor", () => {
  const selects = () => [...container.querySelectorAll("select")];

  it("starts a new one at the first free hour, with a mood not yet scheduled", async () => {
    await show(ScheduledMoodPage, { room: "office" }, "12h");

    expect(container.querySelector("h1")?.textContent).toBe("Schedule a mood");
    const [from, to] = selects();
    expect(from?.value).toBe("1020");
    expect(to?.value).toBe("1080");
    expect(from?.selectedOptions[0]?.textContent).toBe("5:00 PM");
    expect(to?.selectedOptions[0]?.textContent).toBe("6:00 PM");
    const checked = container.querySelector('button[aria-pressed="true"]');
    expect(checked?.textContent).toContain("Library");
    expect(container.textContent).toContain("1 hour");
  });

  it("dims the starts another scheduled mood holds, and ends only up to the next", async () => {
    await show(ScheduledMoodPage, { room: "office" });
    const [from, to] = selects();

    const option = (select: HTMLSelectElement, value: string) =>
      [...select.options].find((each) => each.value === value)!;
    expect(option(from!, "1005")).toMatchObject({
      disabled: true,
      textContent: "16:45 · Focus",
    });
    expect(option(from!, "1020").disabled).toBe(false);
    expect([...to!.options].map((each) => each.textContent).at(-1)).toBe(
      "18:30",
    );
  });

  it("saves it, and leaves", async () => {
    await show(ScheduledMoodPage, { room: "office" });
    const [from] = selects();
    await choose(from!, "1035");
    await press(row("Night"));

    await press(buttons().find((each) => each.textContent === "Save"));

    expect(calls("moods.scheduleMood")).toEqual([
      { roomId: "office", moodId: "night", start: 1035, end: 1095 },
    ]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("shows the room's moods as their tiles, glowing, the chosen one White", async () => {
    await show(ScheduledMoodPage, { room: "office" });
    const tile = (name: string) =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (each) => each.textContent === name,
      );

    expect(tile("Library")?.dataset.look).toBe("on");
    expect(tile("Night")?.dataset.look).toBe("off");
    expect(tile("Night")?.hasAttribute("data-glow")).toBe(true);
    expect(container.querySelector("canvas")).toBeNull();

    await press(row("Night"));

    expect(tile("Night")?.getAttribute("aria-pressed")).toBe("true");
    expect(tile("Library")?.getAttribute("aria-pressed")).toBe("false");
  });

  it.each(["Cancel", "Escape"])(
    "keeps the scheduled mood and returns focus after %s",
    async (action) => {
      await show(ScheduledMoodPage, { room: "office", id: "s3" });
      const opener = row("Remove from the schedule")!;
      opener.focus();
      await press(opener);
      expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
      expect(document.activeElement).toBe(inAlert("Cancel"));

      if (action === "Escape") {
        await act(async () => {
          document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
        });
      } else {
        await press(inAlert("Cancel"));
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      expect(calls("moods.unscheduleMood")).toEqual([]);
      expect(back).not.toHaveBeenCalled();
      expect(container.querySelector("h1")?.textContent).toBe("Scheduled mood");
      expect(document.activeElement).toBe(opener);
    },
  );

  it("changes one already scheduled, and takes it off the schedule once asked", async () => {
    await show(ScheduledMoodPage, { room: "office", id: "s3" });
    expect(container.querySelector("h1")?.textContent).toBe("Scheduled mood");
    const [from, to] = selects();
    expect([from?.value, to?.value]).toEqual(["1110", "1320"]);
    expect(container.textContent).toContain("3 hours 30 minutes");

    await press(row("Remove from the schedule"));
    const alert = document.querySelector('[role="alertdialog"]');
    expect(alert?.textContent).toContain("Take Evening off the schedule?");
    // Focus starts on Cancel, so Return never removes it.
    expect(document.activeElement?.textContent).toBe("Cancel");
    await press(inAlert("Remove"));

    expect(calls("moods.unscheduleMood")).toEqual([{ id: "s3" }]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("leaves for a scheduled mood that went", async () => {
    await show(ScheduledMoodPage, { room: "office", id: "gone" });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      id: undefined,
      action: "moods.scheduleMood",
      label: "Save",
      title: "Couldn't confirm that the schedule was saved",
    },
    {
      id: "s3",
      action: "moods.unscheduleMood",
      label: "Remove",
      title: "Couldn't confirm that this time was removed",
    },
  ])(
    "explains a failed $action and keeps the editor open",
    async ({ id, action, label, title }) => {
      await show(ScheduledMoodPage, { room: "office", ...(id && { id }) });
      const ask = async () => {
        if (id) await press(row("Remove from the schedule"));
      };
      const submit = () =>
        id
          ? inAlert(label)
          : buttons().find((each) => each.textContent === label);
      await ask();
      client.call.mockRejectedValueOnce(new Error("conflict"));
      await press(submit());
      // The alert closes so the problem shows on the page.
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      await ask();

      const alert = container.querySelector('[role="alert"]');
      expect(alert?.querySelector("[data-slot=alert-title]")?.textContent).toBe(
        title,
      );
      expect(alert?.textContent).toContain("check the room's schedule");
      expect(back).not.toHaveBeenCalled();
      expect(submit()?.disabled).toBe(false);

      await press(submit());
      expect(calls(action)).toHaveLength(2);
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(back).toHaveBeenCalledOnce();
    },
  );
});

describe("Moods' main page", () => {
  async function askToDeleteFocus() {
    const menu = container.querySelector<HTMLButtonElement>(
      '[aria-label="Options for Focus in Office"]',
    )!;
    await act(async () => {
      menu.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    await press(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent === "Delete",
      ),
    );
  }

  it("finishes deletion while the schedule refresh is pending and stays successful if it fails", async () => {
    await show(MainPage, {});
    let rejectRefresh!: (error: Error) => void;
    const refresh = new Promise<never>((_, reject) => {
      rejectRefresh = reject;
    });
    client.call.mockImplementation((action, input) =>
      action === "moods.schedules" ? refresh : answer(action, input),
    );
    await askToDeleteFocus();
    await press(row("Delete"));

    expect(calls("moods.deleteMood")).toEqual([{ id: "focus" }]);
    expect(calls("moods.schedules")).toHaveLength(2);
    expect(
      container.querySelector('[aria-label="Run Focus in Office"]'),
    ).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    const morning = container.querySelector<HTMLButtonElement>(
      '[aria-label="Run Morning in Office"]',
    )!;
    expect(morning.disabled).toBe(false);

    await act(async () => rejectRefresh(new Error("schedule unavailable")));

    expect(container.querySelector('[role="alert"]')).toBeNull();
    await press(morning);
    expect(calls("moods.runMood")).toEqual([{ id: "morning" }]);
  });

  it("reports a failed deletion and keeps the mood available", async () => {
    await show(MainPage, {});
    await askToDeleteFocus();
    client.call.mockRejectedValueOnce(new Error("delete unavailable"));
    await press(row("Delete"));

    expect(container.textContent).toContain(
      "Couldn't confirm that Focus was deleted",
    );
    expect(
      container.querySelector<HTMLButtonElement>(
        '[aria-label="Run Focus in Office"]',
      )?.disabled,
    ).toBe(false);
    expect(row("Delete")?.disabled).toBe(false);
    expect(calls("moods.schedules")).toHaveLength(1);
  });

  it("lists every room with lights, what holds it now, and opens it", async () => {
    await show(MainPage, {});

    expect(row("Office")?.textContent).toBe("Office");
    expect(row("Focus until 17:00")).toBeDefined();
    expect(
      container.querySelectorAll('button[aria-label^="Run "][data-glow]'),
    ).toHaveLength(5);
    expect(container.querySelector("canvas")).toBeNull();
    expect(row("Kitchen")).toBeUndefined();
    await press(row("Office"));
    expect(open).toHaveBeenCalledWith("room", { placeId: "office" });
  });

  it("ends every room's tiles with New mood, also when it has none yet", async () => {
    await show(MainPage, {});
    const office = container.querySelector('section[aria-label="Office"]')!;
    const tiles = [...office.querySelectorAll(".tile-grid > *")];
    expect(tiles.at(-1)?.getAttribute("aria-label")).toBe("New mood in Office");
    expect(
      buttons().filter((each) => each.textContent === "New mood"),
    ).toHaveLength(1);

    noMoods = true;
    await show(MainPage, {});
    const empty = container.querySelector('section[aria-label="Office"]')!;
    expect(
      [...empty.querySelectorAll(".tile-grid > *")].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["New mood in Office"]);
    expect(container.textContent).not.toContain("Create your first mood");
  });

  it("creates and runs moods without opening room settings", async () => {
    await show(MainPage, {});
    await press(row("New mood"));
    expect(open).toHaveBeenCalledWith("mood", { room: "office" });
    open.mockClear();
    const named = (name: string) =>
      buttons().find((button) => button.getAttribute("aria-label") === name);
    await press(named("New mood in Office"));
    expect(open).toHaveBeenCalledWith("mood", { room: "office" });
    await press(named("Run Focus in Office"));
    expect(calls("moods.runMood")).toEqual([{ id: "focus" }]);
    await press(row("Focus until 17:00"));
    expect(open).toHaveBeenLastCalledWith("scheduled", {
      room: "office",
      id: schedule.scheduled.find((s) => s.moodId === "focus")!.id,
    });
  });

  it("writes its times as the home does, with 12 hours", async () => {
    await show(MainPage, {}, "12h");
    expect(row("Focus until 5:00 PM")).toBeDefined();
  });
});
