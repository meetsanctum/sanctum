import type {
  CapabilityInfo,
  DeviceInfo,
  LightState,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  createMood,
  deleteMood,
  listMoods,
  orderMoods,
  updateMood,
} from "../../src/moods/actions.js";
import type { MoodState } from "@meetsanctum/app-sdk";
import { assignSmartMood } from "../../src/moods/smart-actions.js";
import { turnOnKey } from "../../src/schedules/turn-on.js";
import { startableHome } from "./core.js";
import { device, lightCapability } from "./home.js";

// Moods publishes each mood as an entity of the standard mood type, in the tile shape room
// sections draw, with whether the room's lights show it: on every change to
// its moods, as its rooms' lights change, and on start for whatever changed
// while it was stopped.

const fan = (on: boolean): CapabilityInfo => ({
  id: "switch",
  kind: "switch",
  features: {},
  state: { on },
  observed: { on },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
});

const homeDevices = () => [
  device("desk", "office", [lightCapability({ on: true, brightness: 40 })]),
  device("ceiling", "office", [lightCapability({ on: false })]),
  device("counter", "kitchen", [lightCapability({ on: true, brightness: 50 })]),
  device("fan", "office", [fan(false)]),
];

const reading = [
  { device: "desk", capability: "light", state: { on: true, brightness: 40 } },
  { device: "ceiling", capability: "light", state: { on: false } },
];
const bright = [
  { device: "desk", capability: "light", state: { on: true, brightness: 100 } },
  {
    device: "ceiling",
    capability: "light",
    state: { on: true, brightness: 100 },
  },
];
const cooking = [
  {
    device: "counter",
    capability: "light",
    state: { on: true, brightness: 50 },
  },
];

// A change that sets a device's light to a state.
const showing = (state: LightState) => (device: DeviceInfo) => {
  device.capabilities = [lightCapability(state)];
};

function home() {
  const started = startableHome({ devices: homeDevices() });
  const { state } = started;
  return {
    ...started,
    /** A mood's entity as the home has it. */
    entity(id: string) {
      const entity = state.entities.get(id);
      return entity && { ...entity, state: entity.state as MoodState };
    },
    /** Whether each mood is active, by name, in the home's entities. */
    active() {
      return Object.fromEntries(
        [...state.entities.values()].map((entity) => [
          entity.name,
          (entity.state as MoodState).active,
        ]),
      );
    },
  };
}

describe("mood entities", () => {
  it("are published in the tile shape room sections draw as moods are made", async () => {
    const { start, call, entity } = home();
    await start();

    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      icon: "book-open",
      lights: reading,
    });
    expect(entity(read.id)).toEqual({
      type: "mood",
      key: read.id,
      name: "Reading",
      state: {
        placeId: "office",
        icon: "book-open",
        name: "Reading",
        order: 0,
        active: true,
        input: { id: read.id },
        // The desk lamp only dims, so warm white.
        colours: [{ colorTemperature: 370 }],
      },
    });

    const lit = await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const aurora = await call(assignSmartMood, {
      roomId: "office",
      definitionId: "aurora",
    });
    const cook = await call(createMood, {
      roomId: "kitchen",
      name: "Cooking",
      lights: cooking,
    });
    expect(entity(lit.id)?.state).toMatchObject({ order: 1, active: false });
    // A smart mood's name in each language, which the core picks for each
    // reader.
    expect(entity(aurora.id)?.state).toMatchObject({
      placeId: "office",
      name: { en: "Aurora", de: "Aurora" },
      icon: "sparkles",
      order: 2,
      active: false,
    });
    expect(entity(cook.id)?.state).toMatchObject({
      placeId: "kitchen",
      order: 0,
      active: true,
    });
  });

  it("glow in the colours their lights take in the room", async () => {
    const { start, call, entity, state, changeDevice } = home();
    state.devices.push(
      device("strip", "office", [
        lightCapability(
          { on: true, colorMode: "color", hue: 280, saturation: 80 },
          {
            features: {
              color: true,
              colorTemperature: { min: 153, max: 500 },
            },
          },
        ),
      ]),
    );
    await start();

    const party = await call(createMood, {
      roomId: "office",
      name: "Party",
      lights: [
        {
          device: "strip",
          capability: "light",
          state: { on: true, hue: 280, saturation: 80 },
        },
        {
          device: "desk",
          capability: "light",
          state: { on: true, brightness: 15 },
        },
        { device: "ceiling", capability: "light", state: { on: false } },
      ],
    });
    // One light each, so the earlier light's first: the desk lamp's warm
    // white.
    expect(entity(party.id)?.state).toMatchObject({
      colours: [{ colorTemperature: 370 }, { hue: 280, saturation: 80 }],
    });

    const dark = await call(createMood, {
      roomId: "office",
      name: "Dark",
      lights: [
        { device: "desk", capability: "light", state: { on: false } },
        { device: "ceiling", capability: "light", state: { on: false } },
      ],
    });
    expect(entity(dark.id)?.state).not.toHaveProperty("colours");

    // A light that leaves the room takes its colour with it.
    await changeDevice("strip", (strip) => {
      strip.roomId = "kitchen";
    });
    expect(entity(party.id)?.state).toMatchObject({
      colours: [{ colorTemperature: 370 }],
      dim: true,
    });
  });

  it("keep offline lights' colours and dim look", async () => {
    const { start, call, entity, state, changeDevice } = home();
    for (const [id, hue, brightness] of [
      ["desk", 280, 15],
      ["ceiling", 120, 80],
    ] as const) {
      state.devices.find((device) => device.id === id)!.capabilities = [
        lightCapability(
          { on: true, colorMode: "color", hue, saturation: 80, brightness },
          { features: { color: true } },
        ),
      ];
    }
    await start();
    const mood = await call(createMood, {
      roomId: "office",
      name: "Evening",
      lights: [
        {
          device: "desk",
          capability: "light",
          state: { on: true, hue: 280, saturation: 80, brightness: 15 },
        },
        {
          device: "ceiling",
          capability: "light",
          state: { on: true, hue: 120, saturation: 80, brightness: 15 },
        },
      ],
    });
    const look = {
      colours: [
        { hue: 120, saturation: 80 },
        { hue: 280, saturation: 80 },
      ],
      dim: true,
    };
    expect(entity(mood.id)?.state).toMatchObject({ active: false, ...look });

    await changeDevice("ceiling", (ceiling) => {
      ceiling.availability = "offline";
    });

    expect(entity(mood.id)?.state).toMatchObject({ active: true, ...look });
  });

  it("publish a smart mood again when the home language changes", async () => {
    const { start, call, entity, state, hand } = home();
    await start();
    const { id } = await call(assignSmartMood, {
      roomId: "office",
      definitionId: "quiet-harbor",
    });
    expect(entity(id)).toMatchObject({ name: "Quiet harbour" });

    const before = { kind: "home" as const, ...state.places.home };
    state.places.home.language = "de";
    await hand({
      name: "place.changed",
      place: { kind: "home", ...state.places.home },
      before,
    });
    expect(entity(id)).toMatchObject({ name: "Ruhiger Hafen" });
  });

  it("follow a mood's changes, its room's order and its deletion", async () => {
    const { start, call, entity, state } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    const lit = await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });

    await call(updateMood, { id: read.id, name: "Evening", icon: "moon" });
    expect(entity(read.id)).toMatchObject({
      name: "Evening",
      state: { name: "Evening", icon: "moon", order: 0 },
    });

    await call(orderMoods, { roomId: "office", moodIds: [lit.id] });
    expect(entity(lit.id)?.state.order).toBe(0);
    expect(entity(read.id)?.state.order).toBe(1);

    await call(deleteMood, { id: lit.id });
    expect([...state.entities.keys()]).toEqual([read.id]);
    expect(entity(read.id)?.state.order).toBe(0);
  });

  it("are active while the room's lights show them, offline lights aside", async () => {
    const { start, call, changeDevice, addDevice, removeDevice, active } =
      home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    await call(assignSmartMood, { roomId: "office", definitionId: "aurora" });
    expect(active()).toEqual({ Reading: true, Bright: false, Aurora: false });

    await changeDevice("desk", showing({ on: true, brightness: 80 }));
    expect(active()).toEqual({ Reading: false, Bright: false, Aurora: false });
    // Within a level of 2.
    await changeDevice("desk", showing({ on: true, brightness: 41 }));
    expect(active()).toEqual({ Reading: true, Bright: false, Aurora: false });

    // Every other light in the room must be off, unless it is offline.
    await changeDevice("ceiling", showing({ on: true, brightness: 10 }));
    expect(active().Reading).toBe(false);
    await changeDevice("ceiling", (ceiling) => {
      ceiling.availability = "offline";
    });
    expect(active().Reading).toBe(true);

    // A light that joins the room on, and leaves it again.
    await addDevice(
      device("lamp", "office", [lightCapability({ on: true, brightness: 5 })]),
    );
    expect(active().Reading).toBe(false);
    await removeDevice("lamp");
    expect(active().Reading).toBe(true);

    // A smart mood follows the room's lights as they are.
    await changeDevice("ceiling", (ceiling) => {
      ceiling.availability = "online";
      ceiling.capabilities = [lightCapability({ on: true, brightness: 70 })];
    });
    await changeDevice("desk", showing({ on: true, brightness: 70 }));
    expect(active()).toEqual({ Reading: false, Bright: false, Aurora: true });
  });

  it("change in both rooms when a light moves between them", async () => {
    const { start, call, changeDevice, active } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "kitchen",
      name: "Cooking",
      lights: cooking,
    });
    expect(active()).toEqual({ Reading: true, Cooking: true });

    await changeDevice("counter", (counter) => {
      counter.roomId = "office";
    });

    // The office has a light on that Reading keeps off; the kitchen has
    // none of Cooking's lights left.
    expect(active()).toEqual({ Reading: false, Cooking: false });
  });

  it("follow mood edits", async () => {
    const { start, call, changeDevice, active } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await changeDevice("desk", showing({ on: true, brightness: 80 }));
    expect(active().Reading).toBe(false);

    await call(updateMood, {
      id: read.id,
      lights: [
        {
          device: "desk",
          capability: "light",
          state: { on: true, brightness: 80 },
        },
      ],
    });

    expect(active().Reading).toBe(true);
  });

  it("are none of them active while several match", async () => {
    const { start, call, active, entity } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    const again = await call(createMood, {
      roomId: "office",
      name: "Reading again",
      lights: reading,
    });
    expect(active()).toEqual({ Reading: false, "Reading again": false });

    await call(deleteMood, { id: again.id });

    expect(entity(read.id)?.state.active).toBe(true);
  });

  it("are published only when they change", async () => {
    const { start, call, changeDevice, state } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const published = state.publications;

    // A light that still shows Reading, a switch, a room without moods.
    await changeDevice("desk", showing({ on: true, brightness: 39 }));
    await changeDevice("fan", (device) => {
      device.capabilities = [fan(true)];
    });
    await changeDevice("counter", showing({ on: false }));
    expect(state.publications).toBe(published);

    // Reading stops showing; Bright was not active and is not now.
    await changeDevice("desk", showing({ on: true, brightness: 80 }));
    expect(state.publications).toBe(published + 1);
  });

  it("publish a light report without listing the home's mood entities", async () => {
    const { start, call, changeDevice, core, active, state } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    const own = vi.spyOn(core, "ownEntities");
    const publications = state.publications;

    await changeDevice("desk", showing({ on: true, brightness: 80 }));

    expect(active()).toEqual({ Reading: false });
    expect(state.publications).toBe(publications + 1);
    expect(own).not.toHaveBeenCalled();
  });

  it("retry a failed first publication on the next light event", async () => {
    const { start, call, changeDevice, state, entity } = home();
    await start();
    state.refusing = true;
    await expect(
      call(createMood, {
        roomId: "office",
        name: "Reading",
        lights: reading,
      }),
    ).rejects.toThrow();
    const [read] = await call(listMoods, { roomId: "office" });
    expect(entity(read!.id)).toBeUndefined();

    state.refusing = false;
    await changeDevice("desk", showing({ on: true, brightness: 39 }));

    expect(entity(read!.id)).toMatchObject({
      name: "Reading",
      state: { active: true },
    });
  });

  it("retry a failed update even when its computed state has not changed", async () => {
    const { start, call, changeDevice, state, entity } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    state.refusing = true;
    await expect(
      call(updateMood, { id: read.id, name: "Evening" }),
    ).rejects.toThrow();
    expect(entity(read.id)?.name).toBe("Reading");

    state.refusing = false;
    await changeDevice("desk", showing({ on: true, brightness: 39 }));

    expect(entity(read.id)).toMatchObject({
      name: "Evening",
      state: { name: "Evening", active: true },
    });
    const published = state.publications;
    await changeDevice("desk", showing({ on: true, brightness: 40 }));
    expect(state.publications).toBe(published);
  });

  it("retry a failed background publication on the next light report", async () => {
    const { start, call, changeDevice, state, entity } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    expect(entity(read.id)?.state.active).toBe(true);
    const publications = state.publications;

    state.refusing = true;
    await changeDevice("desk", showing({ on: true, brightness: 80 }));
    expect(entity(read.id)?.state.active).toBe(true);

    // Both reports leave Reading inactive, so the rejected state must be
    // retried even though the next report computes the same state.
    state.refusing = false;
    await changeDevice("desk", showing({ on: true, brightness: 81 }));

    expect(entity(read.id)?.state.active).toBe(false);
    expect(state.publications).toBe(publications + 1);
  });

  it("catch up on start with what changed while Moods was stopped", async () => {
    const { start, call, state, entity } = home();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    const lit = await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const cook = await call(createMood, {
      roomId: "kitchen",
      name: "Cooking",
      lights: cooking,
    });
    // A deletion whose entity the core would not take out.
    state.refusing = true;
    await expect(call(deleteMood, { id: lit.id })).rejects.toThrow();
    state.refusing = false;
    expect(state.entities.has(lit.id)).toBe(true);
    // While stopped: the desk changed unheard, and the home lost Cooking.
    state.devices[0]!.capabilities = [
      lightCapability({ on: true, brightness: 100 }),
    ];
    state.entities.delete(cook.id);

    await start();

    expect([...state.entities.keys()].sort()).toEqual(
      [read.id, cook.id].sort(),
    );
    expect(entity(read.id)?.state).toMatchObject({ order: 0, active: false });
    expect(entity(cook.id)?.state.active).toBe(true);
  });

  it("catch up on resume with what the core missed while it was away", async () => {
    const { start, resume, call, state, entity } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    const cook = await call(createMood, {
      roomId: "kitchen",
      name: "Cooking",
      lights: cooking,
    });
    const followed = [...state.followed];
    // While the core was away: the desk changed unheard, and the next core
    // lacks Cooking.
    state.devices[0]!.capabilities = [
      lightCapability({ on: true, brightness: 100 }),
    ];
    state.entities.delete(cook.id);

    await resume();

    expect([...state.entities.keys()].sort()).toEqual(
      [read.id, cook.id].sort(),
    );
    expect(entity(read.id)?.state.active).toBe(false);
    expect(entity(cook.id)?.state.active).toBe(true);
    // What it follows stays as its start left it.
    expect(state.followed).toEqual(followed);
  });

  it("follow a room's lights from their reports, reading no device from the core", async () => {
    const { start, call, changeDevice, state, active } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const read = state.deviceReads;

    // A room switched to another mood: each of its lights reports.
    await changeDevice("desk", showing({ on: true, brightness: 100 }));
    expect(active()).toEqual({ Reading: false, Bright: false });
    await changeDevice("ceiling", showing({ on: true, brightness: 100 }));
    expect(active()).toEqual({ Reading: false, Bright: true });
    // And switched off, which keeps what it showed for turning it on again.
    await changeDevice("desk", showing({ on: false }));
    await changeDevice("ceiling", showing({ on: false }));

    expect(active()).toEqual({ Reading: false, Bright: false });
    expect(state.entities.get(turnOnKey("office"))).toBeDefined();
    expect(state.deviceReads).toBe(read);
  });

  it("read the devices again once what Moods may read has changed", async () => {
    const { start, call, changeDevice, grant, state, active } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    expect(active()).toEqual({ Reading: true });

    // Out of Moods' sight the ceiling light comes on, which no event says.
    await grant("devices.control:light", false);
    state.devices.find((each) => each.id === "ceiling")!.capabilities = [
      lightCapability({ on: true, brightness: 10 }),
    ];
    await grant("devices.control:light", true);
    // Within a level of 2: the desk's own report leaves Reading as it was.
    await changeDevice("desk", showing({ on: true, brightness: 41 }));

    expect(active()).toEqual({ Reading: false });
  });

  it("take a burst of light reports in one pass, holding no report for it", async () => {
    const {
      start,
      call,
      reportDevice,
      published,
      holdPublication,
      state,
      active,
    } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const publications = state.publications;

    // A press switches the room to Bright: the desk's report starts a pass,
    // whose publication waits…
    const held = holdPublication();
    await reportDevice("desk", showing({ on: true, brightness: 100 }));
    await held.reached;
    // …while the ceiling light reports, twice, and is handled at once.
    await reportDevice("ceiling", showing({ on: true, brightness: 60 }));
    await reportDevice("ceiling", showing({ on: true, brightness: 100 }));
    held.release();
    await published();

    expect(active()).toEqual({ Reading: false, Bright: true });
    // Reading off from the first pass; Bright on from the next, which took
    // both of the ceiling's reports and published nothing in between.
    expect(state.publications).toBe(publications + 2);
  });

  it("publish a light's changes without writing to Moods' database", async () => {
    const { start, call, changeDevice, state, active } = home();
    await start();
    await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });
    await call(createMood, {
      roomId: "office",
      name: "Bright",
      lights: bright,
    });
    const writes = state.writes;
    const publications = state.publications;

    await changeDevice("desk", showing({ on: true, brightness: 100 }));
    await changeDevice("ceiling", showing({ on: true, brightness: 100 }));

    expect(active()).toEqual({ Reading: false, Bright: true });
    expect(state.publications).toBe(publications + 2);
    expect(state.writes).toBe(writes);
  });

  it("never land a room read before a change after one read since", async () => {
    const { start, call, changeDevice, holdPublication, entity } = home();
    await start();
    const read = await call(createMood, {
      roomId: "office",
      name: "Reading",
      lights: reading,
    });

    // The desk's report reads the room, then waits for its publication…
    const held = holdPublication();
    const reported = changeDevice(
      "desk",
      showing({ on: true, brightness: 80 }),
    );
    await held.reached;
    // …while the mood is renamed, and its rename waits its turn.
    const renamed = call(updateMood, { id: read.id, name: "Evening" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    held.release();
    await Promise.all([reported, renamed]);

    expect(entity(read.id)).toMatchObject({
      name: "Evening",
      state: { name: "Evening", active: false },
    });
  });
});
