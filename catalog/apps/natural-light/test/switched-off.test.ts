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

function holdCommand() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  return { held, release };
}

describe("a room switched off while its lights are in a mood", () => {
  it("follows multiple capabilities together within the command limit", async () => {
    const run = running();
    const { app, core, check, advance } = run;
    const devices = ["desk", "shelf"];
    for (const id of devices) {
      core.addLight(id, id, { ...on, colorTemperature: 153 });
      core.state.devices.at(-1)!.capabilities = Array.from(
        { length: 6 },
        (_, index) => ({
          ...structuredClone(core.light(id)),
          id: `light-${index}`,
        }),
      );
    }
    await app.start!(core.ctx, { reason: "started" });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    try {
      await check();
      advance(minute);
      for (const device of core.state.devices) {
        for (const { id } of device.capabilities) {
          core.set(device.id, { hue: 120, saturation: 80 }, moods, id);
          core.set(device.id, { on: false }, byHand, id);
        }
      }
      const started = new Set<string>();
      const from = core.state.sent.length;
      core.state.beforeCommand = async (device, capability) => {
        started.add(`${device}/${capability}`);
        await held;
      };
      await Promise.all(devices.map((id) => core.changed(id)));

      await expect.poll(() => started.size).toBe(8);
      expect(new Set([...started].map((id) => id.split("/")[0]))).toEqual(
        new Set(devices),
      );
      release();
      await looksAfter(run, from, 12);
    } finally {
      release();
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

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

  it("takes new settings before device reports that arrive while a look is held", async () => {
    const { app, core } = await inAMood();
    const ceiling = holdCommand();
    try {
      let started = false;
      core.state.beforeCommand = async (device) => {
        if (device !== "ceiling") return;
        started = true;
        await ceiling.held;
      };
      core.set("ceiling", { on: false }, byHand);
      await core.changed("ceiling");
      await expect.poll(() => started).toBe(true);

      const statusAtRead = new Map<string, unknown>();
      for (const id of ["sensor-1", "sensor-2", "sensor-3"]) {
        core.addLight(id, id, null);
        core.state.devices.at(-1)!.capabilities = [];
      }
      core.state.beforeDeviceRead = (device) => {
        if (!device.startsWith("sensor-")) return;
        const target = core.state.entities.get("ceiling/light")?.state;
        statusAtRead.set(device, target);
      };
      await core.changeSettings({ on: false });
      await core.changed("sensor-1");
      await core.changed("sensor-2");
      await core.changed("sensor-3");
      ceiling.release();

      await expect
        .poll(() => [...statusAtRead.values()])
        .toEqual(
          Array.from({ length: 3 }, () =>
            expect.objectContaining({ status: "off" }),
          ),
        );
    } finally {
      ceiling.release();
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("finishes a pass once the devices it started with are done and its later lights have drained", async () => {
    const run = await inAMood();
    const { app, core } = run;
    const ceiling = holdCommand();
    const desk = holdCommand();
    try {
      const started: string[] = [];
      core.state.beforeCommand = async (device) => {
        started.push(device);
        if (device === "ceiling") await ceiling.held;
        if (device === "desk") await desk.held;
      };
      const from = core.state.sent.length;
      core.set("ceiling", { on: false }, byHand);
      await core.changed("ceiling");
      await expect.poll(() => started).toEqual(["ceiling"]);
      core.set("desk", { on: false }, byHand);
      await core.changed("desk");
      await expect.poll(() => started).toEqual(["ceiling", "desk"]);

      ceiling.release();
      await expect
        .poll(() => core.state.entities.get("ceiling/light")?.state)
        .toMatchObject({ status: "following" });
      core.set("shelf", { on: false }, byHand);
      await core.changed("shelf");
      await new Promise((resolve) => setImmediate(resolve));
      expect(started).toEqual(["ceiling", "desk"]);

      desk.release();
      await looksAfter(run, from, room.length);
      expect(started).toEqual(room);
    } finally {
      ceiling.release();
      desk.release();
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("reports a failed device read after the other lights finish", async () => {
    const run = await inAMood();
    const { app, core, advance, now } = run;
    let releaseShelf!: () => void;
    const shelf = new Promise<void>((resolve) => (releaseShelf = resolve));
    try {
      let shelfStarted = false;
      let deskRead = false;
      core.state.beforeDeviceRead = (device) => {
        if (device === "desk") {
          deskRead = true;
          throw new Error("The desk did not answer");
        }
      };
      core.state.beforeCommand = async (device) => {
        if (device === "shelf") {
          shelfStarted = true;
          await shelf;
        }
      };
      advance(minute);
      const from = core.state.sent.length;
      for (const id of room) core.set(id, { on: false }, byHand);
      await Promise.all(room.map((id) => core.changed(id)));

      await expect.poll(() => deskRead && shelfStarted).toBe(true);
      await new Promise((resolve) => setImmediate(resolve));
      expect(core.state.logs).not.toContainEqual(
        expect.stringContaining("The desk did not answer"),
      );

      releaseShelf();
      const sent = await looksAfter(run, from, room.length - 1);
      expect(sent.map(({ device }) => device).sort()).toEqual([
        "ceiling",
        "shelf",
      ]);
      expect(core.light("shelf").state).toMatchObject(curveAt(now()));
      await expect
        .poll(() => core.state.logs)
        .toContainEqual(expect.stringContaining("The desk did not answer"));
    } finally {
      releaseShelf();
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
      for (const id of room) core.state.entities.delete(`${id}/light`);
      for (const id of room) core.set(id, { on: false }, byHand);
      await Promise.all(room.map((id) => core.changed(id)));
      await expect
        .poll(() =>
          room.map((id) => core.state.entities.get(`${id}/light`)?.state),
        )
        .toEqual(
          room.map(() => expect.objectContaining({ status: "following" })),
        );

      expect(run.sentFrom(from)).toEqual([]);
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });
});
