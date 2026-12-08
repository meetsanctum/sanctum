import { describe, expect, it, vi } from "vitest";

import { moods, off, on, running } from "./running.js";

// A room's button and its rule for turning the room on are kept in memory
// as they went out, not written to Natural Light's database: each write
// waits for the disk, and on a slow one a write ahead of the button held it
// for seconds. The database keeps only which rooms have a button, so they
// can be taken out after a restart.

function home() {
  const run = running();
  const { core } = run;
  core.addLight("ceiling", "Ceiling", { ...on, colorTemperature: 153 });
  core.addLight("desk", "Desk lamp", { ...off, colorTemperature: 153 });
  for (const device of core.state.devices) device.roomId = "office";
  const button = () =>
    core.state.entities.get("room:office")?.state as
      { active: boolean } | undefined;
  return { ...run, button };
}

// Starts the app and checks once, so the room's lights follow and its
// button is out, and forgets what was done until then.
async function started() {
  const context = home();
  const { app, core, check } = context;
  await app.start!(core.ctx, { reason: "started" });
  await check();
  core.state.done.length = 0;
  return context;
}

describe("a room's button, kept in memory", () => {
  it("turns grey without writing to the database", async () => {
    const { app, core, button } = await started();
    try {
      core.set("ceiling", { colorTemperature: 300, brightness: 40 }, moods);
      await core.changed("ceiling");

      await vi.waitFor(() => expect(button()?.active).toBe(false));
      expect(core.state.done).not.toContain("write room_buttons");
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("goes out before a light's pause is written, however slow the core is to list the lights", async () => {
    const { app, core } = await started();
    // The core takes a while to list every device, as while it runs a mood,
    // and only the button waits for that list: following the light alone
    // would write its pause first.
    const list = core.ctx.devices.list.bind(core.ctx.devices);
    vi.spyOn(core.ctx.devices, "list").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return list();
    });
    try {
      core.set("ceiling", { colorTemperature: 300, brightness: 40 }, moods);
      await core.changed("ceiling");

      await vi.waitFor(() =>
        expect(core.state.done).toContain("write followed_lights"),
      );
      const { done } = core.state;
      expect(done).toContain("publish room:office");
      expect(done.indexOf("publish room:office")).toBeLessThan(
        done.indexOf("write followed_lights"),
      );
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("goes out again with the room's next publication once the core refused it", async () => {
    const { app, core, button } = await started();
    try {
      core.state.refusals = 1;
      core.set("ceiling", { colorTemperature: 300, brightness: 40 }, moods);
      await core.changed("ceiling");

      // The pass that follows the light publishes the room again.
      await vi.waitFor(() => expect(button()?.active).toBe(false));
      expect(core.state.logs.join("\n")).toContain(
        "could not publish the room buttons",
      );
      expect(core.state.refusals).toBe(0);
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("is taken out after a restart once its room has no light that follows", async () => {
    const { app, core, button } = await started();
    await app.stop!(core.ctx, { reason: "shutdown" });
    expect(button()).toBeDefined();
    // Both lights leave the home while Natural Light is stopped.
    core.state.devices.length = 0;

    await app.start!(core.ctx, { reason: "started" });
    try {
      expect(button()).toBeUndefined();
      expect(core.state.entities.has("turn-on:office")).toBe(false);
      expect(core.state.done).toContain("write room_buttons");
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("writes its room's row only once, however often it changes", async () => {
    const { app, core, check, button } = await started();
    try {
      for (const brightness of [40, 60, 40]) {
        core.set("ceiling", { colorTemperature: 300, brightness }, moods);
        await core.changed("ceiling");
        await vi.waitFor(() => expect(button()?.active).toBe(false));
        await check();
      }

      expect(core.state.done).not.toContain("write room_buttons");
    } finally {
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });
});
