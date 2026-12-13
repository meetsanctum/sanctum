import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionError, type TurnOn } from "@meetsanctum/app-sdk";

import {
  createMood,
  deleteMood,
  orderMoods,
  updateMood,
} from "../../src/moods/actions.js";
import { listMotion, setMotion } from "../../src/motion/actions.js";
import { slotMotion } from "../../src/motion/slot.js";
import { scheduleMood, unscheduleMood } from "../../src/schedules/actions.js";
import { applySchedule } from "../../src/schedules/jobs.js";
import { startableHome } from "../moods/core.js";
import {
  device,
  lightCapability,
  motionCapability,
  illuminanceCapability,
} from "../moods/home.js";

const roomId = "kitchen";
const arrive = { roomId, quietMinutes: null };
const quiet = { roomId, quietMinutes: 10 } as const;
const time = (hour: number) =>
  vi.setSystemTime(new Date(Date.UTC(2026, 9, 30, hour)));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  time(1);
});
afterEach(() => vi.useRealTimers());

async function kitchen() {
  const app = startableHome({
    devices: [
      device("counter", roomId, [lightCapability({ on: false })]),
      device("sensor", roomId, [
        motionCapability(true),
        illuminanceCapability(4),
      ]),
    ],
  });
  await app.start();
  const { call } = app;
  const { id: moodId } = await call(createMood, {
    roomId,
    name: "Midnight",
    icon: "moon",
    lights: [
      {
        device: "counter",
        capability: "light",
        state: { on: true, brightness: 10 },
      },
    ],
  });
  const slot = {
    roomId,
    moodId,
    start: 23 * 60,
    end: 6 * 60,
    motion: { turnOffAfter: 10, darkerThan: 30 },
  } as const;
  const show = (brightness: number) =>
    app.changeDevice("counter", (d) => {
      d.capabilities = [lightCapability({ on: true, brightness })];
    });
  return { ...app, slot, show };
}

describe("motion in one scheduled slot", () => {
  it("runs only overnight, with all lights off and a reading below the chosen level", async () => {
    const { call, slot, state, show, changeDevice } = await kitchen();
    await call(scheduleMood, {
      roomId,
      moodId: slot.moodId,
      start: 8 * 60,
      end: 10 * 60,
    });
    await call(scheduleMood, slot);
    expect([...state.workflows.keys()].sort()).toEqual([
      "slot-motion:kitchen:10",
      "slot-motion:kitchen:on",
    ]);
    expect(
      state.workflows.get("slot-motion:kitchen:on")?.graph.nodes.at(-1),
    ).toMatchObject({ piece: "moods.slotMotion", config: arrive });
    expect(state.workflows.get("slot-motion:kitchen:10")?.graph).toEqual({
      version: 1,
      nodes: [
        {
          id: "quiet",
          kind: "trigger",
          piece: "noMotion",
          config: { place: { kind: "room", id: roomId }, forMinutes: 10 },
        },
        {
          id: "anyOn",
          kind: "condition",
          piece: "lights",
          config: { place: { kind: "room", id: roomId }, are: "anyOn" },
        },
        {
          id: "off",
          kind: "step",
          app: "sanctum.moods",
          piece: "moods.slotMotion",
          config: quiet,
        },
      ],
      edges: [
        { from: "quiet", to: "anyOn" },
        { from: "anyOn", to: "off" },
      ],
    });
    time(9);
    expect((await call(slotMotion, arrive)).sent).toBe(0);
    time(6);
    expect((await call(slotMotion, arrive)).sent).toBe(0);
    time(23);
    await changeDevice("sensor", (d) => {
      d.capabilities = [motionCapability(true), illuminanceCapability(30)];
    });
    expect((await call(slotMotion, arrive)).sent).toBe(0);
    await changeDevice("sensor", (d) => {
      d.capabilities = [motionCapability(true), illuminanceCapability(1)];
    });
    time(2);
    expect((await call(slotMotion, arrive)).sent).toBe(1);
    expect(state.commands.at(-1)?.command).toMatchObject({
      on: true,
      brightness: 10,
    });
    await show(10);
    expect((await call(slotMotion, arrive)).sent).toBe(0);
    expect((await call(slotMotion, { roomId, quietMinutes: 5 })).sent).toBe(0);
    expect((await call(slotMotion, quiet)).sent).toBe(1);
    expect(state.commands.at(-1)?.command).toEqual({ on: false });
  });
  it("never takes over an already-lit room at the start of a motion slot", async () => {
    const { call, slot, show, state } = await kitchen();
    await call(scheduleMood, slot);
    await show(10);
    expect(
      (await call(applySchedule, { roomId, minute: slot.start })).ran,
    ).toBe("nothing");
    expect((await call(slotMotion, arrive)).sent).toBe(0);
    expect((await call(slotMotion, quiet)).sent).toBe(0);
    expect(state.commands).toEqual([]);
  });
  it("keeps ownership as sibling lights report their commands separately", async () => {
    const { call, slot, changeDevice, state } = await kitchen();
    await changeDevice("counter", (d) => {
      d.capabilities.push({ ...lightCapability({ on: false }), id: "second" });
    });
    const { id: moodId } = await call(createMood, {
      roomId,
      name: "Both lights",
      lights: ["light", "second"].map((capability) => ({
        device: "counter",
        capability,
        state: { on: true, brightness: 10 },
      })),
    });
    await call(scheduleMood, { ...slot, moodId });
    expect((await call(slotMotion, arrive)).sent).toBe(2);
    for (const capability of ["light", "second"]) {
      await changeDevice("counter", (d) => {
        d.capabilities = d.capabilities.map((cap) =>
          cap.id === capability
            ? { ...lightCapability({ on: true, brightness: 10 }), id: cap.id }
            : cap,
        );
      });
    }
    state.commands.length = 0;
    expect((await call(slotMotion, quiet)).sent).toBe(2);
    expect(
      state.commands.map(({ capability, command }) => [capability, command]),
    ).toEqual([
      ["light", { on: false }],
      ["second", { on: false }],
    ]);
  });
  it.each(["partial failure", "refusal"])(
    "relinquishes the timer after an activation's %s",
    async (failure) => {
      const { call, slot, changeDevice, state, core } = await kitchen();
      await changeDevice("counter", (d) => {
        d.capabilities.push({
          ...lightCapability({ on: false }),
          id: "second",
        });
      });
      await call(updateMood, {
        id: slot.moodId,
        lights: ["light", "second"].map((capability) => ({
          device: "counter",
          capability,
          state: { on: true, brightness: 10 },
        })),
      });
      await call(scheduleMood, slot);
      const command = core.command.bind(core);
      const sending = vi
        .spyOn(core, "command")
        .mockImplementation(async (input) => {
          if (input.capability === "second") {
            throw failure === "refusal"
              ? new ActionError("needs_approval")
              : new Error("unavailable");
          }
          return command(input);
        });
      try {
        if (failure === "refusal") {
          await expect(call(slotMotion, arrive)).rejects.toMatchObject({
            code: "needs_approval",
          });
        } else {
          expect(await call(slotMotion, arrive)).toEqual({
            sent: 1,
            failed: [{ device: "counter", capability: "second" }],
          });
        }
      } finally {
        sending.mockRestore();
      }
      await changeDevice("counter", (d) => {
        d.capabilities = ["light", "second"].map((id) => ({
          ...lightCapability({ on: true, brightness: 10 }),
          id,
        }));
      });
      state.commands.length = 0;
      expect(await call(slotMotion, quiet)).toEqual({ sent: 0, failed: [] });
      expect(state.commands).toEqual([]);
    },
  );
  it("leaves lights owned by an earlier occurrence on during the next occurrence", async () => {
    const { call, slot, show, state } = await kitchen();
    await call(scheduleMood, slot);
    expect((await call(slotMotion, arrive)).sent).toBe(1);
    await show(10);
    state.commands.length = 0;
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 31, 1)));
    expect((await call(slotMotion, quiet)).sent).toBe(0);
    expect(state.commands).toEqual([]);
  });
  it("keeps the saved manual turn-on rule while a motion slot holds", async () => {
    const { call, slot, show, state, changeDevice } = await kitchen();
    await show(60);
    await changeDevice("counter", (d) => {
      d.capabilities = [lightCapability({ on: false, brightness: 60 })];
    });
    const fallback = state.entities.get("turn-on:kitchen")?.state as TurnOn;
    expect(fallback).toMatchObject({
      lights: [{ device: "counter", capability: "light", state: { on: true } }],
      rank: "previous",
      until: null,
    });
    await call(scheduleMood, slot);
    expect(state.entities.get("turn-on:kitchen")?.state).toEqual(fallback);
  });
  it("relinquishes the timer after a manual change even if the old brightness returns", async () => {
    const { call, slot, show } = await kitchen();
    await call(scheduleMood, slot);
    await call(slotMotion, arrive);
    await show(10);
    await show(60);
    await show(10);
    expect((await call(slotMotion, quiet)).sent).toBe(0);
  });
  it("keeps the timer and updates workflow names when the room is renamed", async () => {
    const { call, slot, show, state, hand } = await kitchen();
    await call(scheduleMood, slot);
    expect((await call(slotMotion, arrive)).sent).toBe(1);
    await show(10);
    const room = state.places.rooms.find((room) => room.id === roomId)!;
    const before = { kind: "room" as const, ...room };
    room.name = "Cooking";
    await hand({
      name: "place.changed",
      place: { kind: "room", ...room },
      before,
    });
    expect(state.workflows.get("slot-motion:kitchen:on")?.name).toBe(
      "Cooking lights on with motion",
    );
    expect(state.workflows.get("slot-motion:kitchen:10")?.name).toBe(
      "Cooking lights off with no motion",
    );
    state.commands.length = 0;
    expect((await call(slotMotion, quiet)).sent).toBe(1);
    expect(state.commands).toMatchObject([
      { device: "counter", capability: "light", command: { on: false } },
    ]);
  });
  it("keeps the timer through reordering and unrelated mood edits", async () => {
    const { call, slot, show, state } = await kitchen();
    const other = await call(createMood, {
      roomId,
      name: "Daylight",
      lights: [{ device: "counter", capability: "light", state: { on: true } }],
    });
    await call(scheduleMood, slot);
    await call(slotMotion, arrive);
    await show(10);
    await call(orderMoods, { roomId, moodIds: [other.id, slot.moodId] });
    await call(updateMood, {
      id: other.id,
      lights: [
        { device: "counter", capability: "light", state: { on: false } },
      ],
    });
    await call(updateMood, { id: slot.moodId, name: "Night" });
    state.commands.length = 0;
    expect((await call(slotMotion, quiet)).sent).toBe(1);
    expect(state.commands.at(-1)?.command).toEqual({ on: false });
  });
  it("relinquishes the timer when the active motion choices change and return", async () => {
    const { call, slot, show } = await kitchen();
    const { scheduled } = await call(scheduleMood, slot);
    const id = scheduled[0]!.id;
    await call(slotMotion, arrive);
    await show(10);
    await call(scheduleMood, {
      ...slot,
      id,
      motion: { ...slot.motion, darkerThan: 50 },
    });
    await call(scheduleMood, { ...slot, id });
    expect((await call(slotMotion, quiet)).sent).toBe(0);
  });
  it("relinquishes the timer when the controlled lights change and return", async () => {
    const { call, slot, show } = await kitchen();
    await call(scheduleMood, slot);
    await call(slotMotion, arrive);
    await show(10);
    for (const brightness of [60, 10]) {
      await call(updateMood, {
        id: slot.moodId,
        lights: [
          {
            device: "counter",
            capability: "light",
            state: { on: true, brightness },
          },
        ],
      });
    }
    expect((await call(slotMotion, quiet)).sent).toBe(0);
  });
  it("relinquishes the timer on resume even when the lights still match", async () => {
    const { call, slot, show, resume, state } = await kitchen();
    await call(scheduleMood, slot);
    await call(slotMotion, arrive);
    await show(10);
    await resume();
    state.commands.length = 0;
    expect((await call(slotMotion, quiet)).sent).toBe(0);
    expect(state.commands).toEqual([]);
  });
  it("retires legacy workflows and never revives them when motion is removed", async () => {
    const { call, slot, state } = await kitchen();
    await call(setMotion, { roomId, turnOn: true, turnOffAfter: 5 });
    const { scheduled } = await call(scheduleMood, slot);
    expect((await call(listMotion, { roomId }))[0]?.turnOn).toBe(false);
    expect(state.workflows.has("motion-on:kitchen")).toBe(false);
    await expect(
      call(setMotion, { roomId, turnOn: true }),
    ).rejects.toMatchObject({ code: "conflict" });
    const id = scheduled[0]!.id;
    const updated = await call(scheduleMood, {
      ...slot,
      id,
      motion: undefined,
      end: 360,
    });
    expect(updated.scheduled[0]?.motion).toEqual(slot.motion);
    await call(scheduleMood, { ...slot, id, motion: null });
    expect(state.workflows.size).toBe(0);
    await call(scheduleMood, { ...slot, id });
    await call(unscheduleMood, { id });
    expect(state.workflows.size).toBe(0);
    await call(scheduleMood, slot);
    await call(deleteMood, { id: slot.moodId });
    expect(state.workflows.size).toBe(0);
  });
});
