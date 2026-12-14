// @vitest-environment jsdom
import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { AppScope, type PageProps } from "@meetsanctum/ui-sdk";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RoomMotion } from "../../src/motion/room-motion.js";
import { ScheduledMoodPage } from "../../src/ui/scheduled-editor";
import { MainPage } from "../../src/ui/pages";
import { RoomMoodsPage } from "../../src/ui/room-moods";
import type { RoomSchedule } from "../../src/ui/schedules";
import { MoodsProvider } from "../../src/ui/state";
import { moodsWords } from "../../src/words";
import {
  device,
  illuminanceCapability,
  lightCapability,
  motionCapability,
} from "../moods/home";
import { fakeClient } from "./support";

// The Motion section of Moods' page for a room, in each of its states, and
// what a room's line on Moods' main page says of it.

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
    { id: "living", name: "Living room", floorId: null },
    { id: "stairs", name: "Stairs", floorId: null },
    { id: "hall", name: "Hall", floorId: null },
    { id: "bedroom", name: "Bedroom", floorId: null },
  ],
};

const named = (each: DeviceInfo, name: string) => ({ ...each, name });
const lampIn = (room: string) =>
  device(`${room}-lamp`, room, [lightCapability({ on: false })]);
const homeDevices = (): DeviceInfo[] => [
  ...places.rooms.map((room) => lampIn(room.id)),
  named(
    device("office-motion", "office", [
      motionCapability(false),
      illuminanceCapability(318),
    ]),
    "Office motion sensor",
  ),
  named(
    device("stairs-motion", "stairs", [motionCapability(false)]),
    "Stairs motion sensor",
  ),
  named(
    device("hall-motion", "hall", [
      motionCapability(false),
      illuminanceCapability(40),
    ]),
    "Hall motion sensor",
  ),
  named(device("hall-2", "hall", [motionCapability(true)]), "Hall sensor 2"),
  named(
    device(
      "bedroom-motion",
      "bedroom",
      [motionCapability(false), illuminanceCapability(3)],
      "offline",
    ),
    "Bedroom motion sensor",
  ),
];

let root: Root;
let container: HTMLDivElement;
let client: ReturnType<typeof fakeClient>;
let motion: Map<string, RoomMotion>;
const open = vi.fn();
const back = vi.fn();

const still = (roomId: string): RoomMotion => ({
  roomId,
  turnOn: false,
  darkerThan: null,
  turnOffAfter: null,
});
const scheduleOf = (roomId: string): RoomSchedule => ({
  roomId,
  scheduled: [],
  turnOn: "followSchedule",
  snapshot: null,
});

function answer(action: string, input: Record<string, unknown>) {
  switch (action) {
    case "moods.moods":
      return Promise.resolve(
        places.rooms.map((r) => ({
          roomId: r.id,
          id: r.id + "-night",
          name: "Night",
          icon: "moon",
          lights: [],
          smart: null,
        })),
      );
    case "moods.scheduleMood":
      return Promise.resolve(scheduleOf(String(input.roomId)));
    case "moods.schedules":
      return Promise.resolve(places.rooms.map((room) => scheduleOf(room.id)));
    case "moods.motion":
      return Promise.resolve([...motion.values()]);
    case "moods.setMotion": {
      const { roomId, ...change } = input as { roomId: string };
      const next = { ...(motion.get(roomId) ?? still(roomId)), ...change };
      motion.set(roomId, next);
      return Promise.resolve(next);
    }
    default:
      return Promise.resolve({ switched: 1, failed: [] });
  }
}

async function show(
  Page: ComponentType<PageProps>,
  params: PageProps["params"],
  devices = homeDevices(),
  // What Moods holds, when a test takes some of it away.
  permissions?: string[],
) {
  client = fakeClient();
  if (permissions) client.app.permissions = permissions;
  client.devices.mockResolvedValue(devices);
  client.places.mockResolvedValue(places);
  client.call.mockImplementation(answer);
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

const section = () =>
  container.querySelector('section[aria-labelledby="motion-heading"]')!;
// The words after the section's card.
const foot = () => section().nextElementSibling as HTMLElement;
const hint = () =>
  section().querySelector("h2")?.nextElementSibling?.textContent ?? null;
const switches = () =>
  [...section().querySelectorAll('[role="switch"]')] as HTMLButtonElement[];
const switchNamed = (name: string) =>
  switches().find(
    (each) =>
      container.querySelector(`#${each.getAttribute("aria-labelledby")}`)
        ?.textContent === name,
  )!;
const describedBy = (element: Element) =>
  container.querySelector(`#${element.getAttribute("aria-describedby")}`)
    ?.textContent;
const selectNamed = (name: string) =>
  [...section().querySelectorAll("select")].find(
    (each) =>
      container.querySelector(`#${each.getAttribute("aria-labelledby")}`)
        ?.textContent === name,
  );
const turningOn = () => switchNamed("Turn the lights on with motion");
const turningOff = () => switchNamed("Turn the lights off with no motion");
const darker = () => selectNamed("Only when it's darker than");
const after = () => selectNamed("After no motion for");

async function press(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const calls = () =>
  client.call.mock.calls
    .filter(([id]) => id === "moods.setMotion")
    .map(([, input]) => input);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  motion = new Map(places.rooms.map((room) => [room.id, still(room.id)]));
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
  vi.unstubAllGlobals();
});

describe("motion on a scheduled mood", () => {
  const save = () =>
    press(
      [...container.querySelectorAll("button")].find(
        (b) => b.textContent === "Save",
      )!,
    );
  const scheduled = () =>
    client.call.mock.calls
      .filter(([id]) => id === "moods.scheduleMood")
      .map(([, input]) => input);
  it("has no room-wide controls in a new room", async () => {
    await show(RoomMoodsPage, { placeId: "office" });
    expect(section()).toBeNull();
  });
  it("saves the lux threshold and quiet time only with this slot", async () => {
    await show(ScheduledMoodPage, { room: "office" });
    expect(hint()).toBe("Office motion sensor");
    expect(switches()).toHaveLength(1);
    expect(turningOn().getAttribute("aria-checked")).toBe("false");
    expect(describedBy(turningOn())).toContain("Only during this time");
    await press(turningOn());
    expect(switches()).toHaveLength(2);
    expect(describedBy(darker()!)).toBe("Office reads 320 lx now");
    expect([...darker()!.options].map((option) => option.value)).toEqual([
      "any",
      "5",
      "10",
      "30",
      "50",
      "100",
      "200",
    ]);
    await choose(darker()!, "30");
    await press(turningOff());
    expect(after()?.value).toBe("10");
    expect([...after()!.options].map((option) => option.value)).toEqual([
      "2",
      "5",
      "10",
      "15",
      "30",
      "60",
    ]);
    await choose(after()!, "2");
    expect(calls()).toEqual([]);
    expect(scheduled()).toEqual([]);
    await save();
    expect(scheduled()).toEqual([
      expect.objectContaining({
        roomId: "office",
        moodId: "office-night",
        motion: { turnOffAfter: 2, darkerThan: 30 },
      }),
    ]);
    expect(calls()).toEqual([]);
  });

  it("discards the motion draft when cancelled", async () => {
    await show(ScheduledMoodPage, { room: "office" });
    await press(turningOn());
    await press(turningOff());
    await press(
      [...container.querySelectorAll("button")].find(
        (b) => b.textContent === "Cancel",
      )!,
    );
    expect(back).toHaveBeenCalledOnce();
    expect(scheduled()).toEqual([]);
    expect(calls()).toEqual([]);
  });

  it.each(["devices.read:motion", "workflows.manage"])(
    "respects a declined %s request",
    async (missing) => {
      await show(
        ScheduledMoodPage,
        { room: "office" },
        homeDevices(),
        ["devices.read:motion", "workflows.manage"].filter(
          (p) => p !== missing,
        ),
      );
      client.ask.mockResolvedValueOnce(false);
      await press(turningOn());
      expect(client.ask).toHaveBeenCalledWith([
        "devices.read:motion",
        "workflows.manage",
      ]);
      expect(turningOn().getAttribute("aria-checked")).toBe("false");
      await press(turningOn());
      expect(turningOn().getAttribute("aria-checked")).toBe("true");
      await choose(darker()!, "30");
      expect(client.ask).toHaveBeenLastCalledWith(["devices.read:sensor"]);
      await press(turningOn());
      expect(switches()).toHaveLength(1);
      await save();
      expect(scheduled()[0]).not.toHaveProperty("motion");
    },
  );

  it("explains when a room has no motion sensor", async () => {
    await show(ScheduledMoodPage, { room: "living" });
    expect(hint()).toBeNull();
    expect(turningOn().disabled).toBe(true);
    expect(describedBy(turningOn())).toBe("Living room has no motion sensor");
    expect(foot().textContent).toContain("add a motion sensor to Living room");
  });

  it("can still turn off what motion did once its sensor went", async () => {
    motion.set("living", { ...still("living"), turnOn: true });
    await show(RoomMoodsPage, { placeId: "living" });

    expect(turningOn().disabled).toBe(false);
    expect(turningOff().disabled).toBe(true);
    await press(turningOn());
    expect(calls()).toEqual([{ roomId: "living", turnOn: false }]);
  });

  it("dims the light level where its sensor can't read one, whatever was chosen", async () => {
    motion.set("stairs", {
      roomId: "stairs",
      turnOn: true,
      darkerThan: 30,
      turnOffAfter: 2,
    });
    await show(RoomMoodsPage, { placeId: "stairs" });

    expect(darker()?.disabled).toBe(true);
    expect(darker()?.value).toBe("any");
    expect(describedBy(darker()!)).toBe(
      "Its motion sensor doesn't read the light level",
    );
    expect(after()?.value).toBe("2");
  });

  it("says how two sensors share the room", async () => {
    await show(ScheduledMoodPage, { room: "hall" });

    expect(hint()).toBe("Hall motion sensor and Hall sensor 2");
    expect(foot().textContent).toBe(
      "With two sensors, there's motion if either sees it, and no motion once both have been quiet that long.",
    );
  });

  it("says in red when its sensor is offline, and that it reads nothing meanwhile", async () => {
    motion.set("bedroom", {
      roomId: "bedroom",
      turnOn: true,
      darkerThan: 10,
      turnOffAfter: null,
    });
    await show(RoomMoodsPage, { placeId: "bedroom" });

    expect(darker()?.value).toBe("10");
    expect(describedBy(darker()!)).toBe("No reading while it's offline");
    expect(foot().getAttribute("role")).toBe("status");
    expect(foot().className).toContain("text-destructive");
    expect(foot().querySelector("svg")).not.toBeNull();
    expect(foot().textContent).toBe(
      "Bedroom motion sensor is offline, so motion can't turn the lights on until it's back.",
    );
  });

  it("says which sensor still sees while another is offline", async () => {
    const devices = homeDevices().map((each) =>
      each.id === "hall-2"
        ? { ...each, availability: "offline" as const }
        : each,
    );
    await show(ScheduledMoodPage, { room: "hall" }, devices);

    expect(foot().textContent).toBe(
      "Hall sensor 2 is offline, so only Hall motion sensor sees motion until it's back.",
    );
  });
});

describe("a room's line on Moods' main page", () => {
  it("says what motion does to its lights", async () => {
    motion.set("office", {
      roomId: "office",
      turnOn: true,
      darkerThan: null,
      turnOffAfter: 10,
    });
    motion.set("stairs", { ...still("stairs"), turnOn: true });
    motion.set("hall", { ...still("hall"), turnOffAfter: 5 });
    await show(MainPage, {});

    const line = (room: string) =>
      container.querySelector(`section[aria-label="${room}"]`)?.textContent;
    expect(line("Office")).toContain("On and off with motion");
    expect(line("Stairs")).toContain("On with motion");
    expect(line("Hall")).toContain("Off with no motion");
    expect(line("Bedroom")).not.toContain("motion");
  });
});

describe("motion's words", () => {
  it("read an hour as one", () => {
    expect(moodsWords.en.minutes(15)).toBe("15 minutes");
    expect(moodsWords.en.minutes(60)).toBe("1 hour");
  });
});
