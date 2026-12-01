import { describe, expect, it } from "vitest";

import { byHand, curveAt, minute, moods, on, running } from "./running.js";

// Lights someone switches off while natural light runs, as a room's lights
// button or the Assistant does: each that doesn't show the curve's look
// holds it, so it comes back on at the curve. A room's lights take their
// looks side by side, and one that can't be set leaves the others to go on.

const room = ["ceiling", "desk", "shelf"];

async function inAMood() {
  const run = running();
  const { app, core, check, advance } = run;
  for (const id of room) {
    core.addLight(id, id, { ...on, colorTemperature: 153 });
    core.state.devices.at(-1)!.roomId = "office";
  }
  await app.start!(core.ctx, { reason: "started" });
  await check();
  advance(minute);
  for (const id of room) {
    core.set(id, { hue: 120, saturation: 80, brightness: 60 }, moods);
  }
  await check();
  return run;
}

// Natural light's commands since the room was switched off, until they stop
// coming.
async function looksAfter(
  run: ReturnType<typeof running>,
  from: number,
  count: number,
) {
  await expect
    .poll(() => run.sentFrom(from).length, { timeout: 2_000 })
    .toBe(count);
  return run.core.state.sent.slice(from);
}

describe("a room switched off while its lights are in a mood", () => {
  it("has each light hold the curve's look, side by side", async () => {
    const run = await inAMood();
    const { app, core, advance, now } = run;
    try {
      let inFlight = 0;
      let most = 0;
      core.state.beforeCommand = async () => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight--;
      };
      advance(minute);
      const from = core.state.sent.length;
      for (const id of room) core.set(id, { on: false }, byHand);
      await Promise.all(room.map((id) => core.changed(id)));

      const sent = await looksAfter(run, from, room.length);

      expect(sent.map(({ device }) => device).sort()).toEqual(room);
      for (const { command } of sent) {
        expect(command).toEqual({ on: false, ...curveAt(now()) });
      }
      expect(most).toBe(room.length);
      for (const id of room) {
        expect(core.light(id).state).toMatchObject({
          on: false,
          ...curveAt(now()),
        });
      }
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("leaves the others' looks to go on when one light can't be set", async () => {
    const run = await inAMood();
    const { app, core, advance, now } = run;
    try {
      core.state.beforeCommand = async (device) => {
        if (device === "desk") throw new Error("The desk did not answer");
      };
      advance(minute);
      const from = core.state.sent.length;
      for (const id of room) core.set(id, { on: false }, byHand);
      await Promise.all(room.map((id) => core.changed(id)));

      const sent = await looksAfter(run, from, room.length - 1);

      expect(sent.map(({ device }) => device).sort()).toEqual([
        "ceiling",
        "shelf",
      ]);
      expect(core.light("shelf").state).toMatchObject(curveAt(now()));
      await expect
        .poll(() => core.state.logs)
        .toContainEqual(expect.stringContaining("could not set desk"));
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("sends nothing to a light that already shows the curve's look", async () => {
    const run = running();
    const { app, core, check } = run;
    for (const id of room) {
      core.addLight(id, id, { ...on, colorTemperature: 153 });
    }
    await app.start!(core.ctx, { reason: "started" });
    await check();
    try {
      // On the curve, switched off by hand: off, it still shows the look.
      const from = core.state.sent.length;
      for (const id of room) core.set(id, { on: false }, byHand);
      await Promise.all(room.map((id) => core.changed(id)));
      await expect
        .poll(() => core.state.entities.get("ceiling/light")?.state)
        .toMatchObject({ status: "following" });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(run.sentFrom(from)).toEqual([]);
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });
});
