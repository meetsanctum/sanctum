import { describe, expect, it, vi } from "vitest";

import { followedLights } from "../src/schema.js";
import { byHand, minute, moods, on, running } from "./running.js";

// A press of a room's Natural Light button turns it White as soon as the
// lights took their commands, then writes what it ended, every light's row
// in one commit: each commit waits for the disk, and on a slow one the
// button waited seconds behind them. Each light stays the press's until
// its row is written, so following it never reads a row from before.

function home() {
  const run = running();
  const { core } = run;
  core.addLight("ceiling", "Ceiling", { ...on, colorTemperature: 153 });
  core.addLight("desk", "Desk lamp", { ...on, colorTemperature: 153 });
  for (const device of core.state.devices) device.roomId = "office";
  const button = () =>
    core.state.entities.get("room:office")?.state as
      { active: boolean } | undefined;
  const status = (device: string) =>
    (core.state.entities.get(`${device}/light`)?.state as { status: string })
      .status;
  // Every state the button and the lights' targets go out with from now.
  function published() {
    const shown: [string, unknown][] = [];
    const set = core.state.entities.set.bind(core.state.entities);
    vi.spyOn(core.state.entities, "set").mockImplementation((key, entity) => {
      const state = entity.state as { active?: boolean; status?: string };
      shown.push([key, state.active ?? state.status]);
      return set(key, entity);
    });
    return shown;
  }
  // The ceiling on a mood, which pauses it, a minute after the curve.
  async function paused() {
    await run.check();
    run.advance(minute);
    core.set("ceiling", { colorTemperature: 300, brightness: 40 }, moods);
    await run.check();
    expect(status("ceiling")).toBe("paused");
    expect(button()?.active).toBe(false);
  }
  const press = () => run.call("naturalLight.bringRoom", { placeId: "office" });
  return { ...run, button, status, published, paused, press };
}

const count = (done: string[], what: string) =>
  done.filter((each) => each === what).length;

describe("a press of a room's button", () => {
  it("turns it White before any light's row is written, and writes them in one commit", async () => {
    const { core, advance, button, paused, press } = home();
    await paused();
    advance(minute);
    core.state.done.length = 0;

    expect(await press()).toEqual({ failed: [] });

    const { done } = core.state;
    const writes = done.flatMap((each, at) =>
      each === "write followed_lights" ? [at] : [],
    );
    expect(writes).toHaveLength(2);
    expect(done.indexOf("publish room:office")).toBeGreaterThan(-1);
    expect(done.indexOf("publish room:office")).toBeLessThan(writes[0]!);
    expect(count(done, "begin")).toBe(1);
    expect(count(done, "commit")).toBe(1);
    expect(done.indexOf("begin")).toBeLessThan(writes[0]!);
    expect(done.indexOf("commit")).toBeGreaterThan(writes[1]!);
    expect(button()?.active).toBe(true);
  });

  it("goes out White once, pressed in the same moment as the light's pause", async () => {
    const { core, paused, press, published } = home();
    // The clock stands still, so the press's commands are no later than
    // the pause they end: only the rows it writes end it.
    await paused();
    core.state.done.length = 0;
    const shown = published();

    await press();

    expect(shown.filter(([key]) => key === "room:office")).toEqual([
      ["room:office", true],
    ]);
    const { done } = core.state;
    expect(done.indexOf("publish room:office")).toBeLessThan(
      done.indexOf("write followed_lights"),
    );
  });

  it("names a light whose command failed, leaves its row, and stays grey for it", async () => {
    const { core, advance, button, status, paused, press } = home();
    await paused();
    advance(minute);
    core.state.beforeCommand = async (device) => {
      if (device === "ceiling") throw new Error("radio failed");
    };
    core.state.done.length = 0;

    expect(await press()).toEqual({
      failed: [{ device: "ceiling", capability: "light" }],
    });

    expect(count(core.state.done, "write followed_lights")).toBe(1);
    expect(count(core.state.done, "commit")).toBe(1);
    expect(status("ceiling")).toBe("paused");
    expect(status("desk")).toBe("following");
    expect(button()?.active).toBe(false);
  });

  it("sets the lights when their rows can't be written, and lets go of them", async () => {
    const { core, advance, check, status, paused, press } = home();
    await paused();
    advance(minute);
    const before = await core.ctx.storage.db.select().from(followedLights);
    expect(before).toHaveLength(2);
    let updates = 0;
    core.state.beforeQuery = (sql) => {
      if (/^\s*update\s+"followed_lights"/i.test(sql) && ++updates === 2) {
        throw new Error("disk full");
      }
    };
    core.state.done.length = 0;

    expect(await press()).toEqual({ failed: [] });

    expect(updates).toBe(2);
    expect(count(core.state.done, "write followed_lights")).toBe(1);
    expect(core.state.done).toContain("rollback");
    expect(await core.ctx.storage.db.select().from(followedLights)).toEqual(
      before,
    );
    expect(core.state.logs.join("\n")).toContain("could not write");
    // Its target waits for the next check, which reaches every light.
    expect(status("ceiling")).toBe("paused");
    core.state.beforeQuery = null;
    await check();
    expect(status("ceiling")).toBe("following");
  });

  it("writes the rows and publishes the button again when the core refused it", async () => {
    const { core, advance, check, button, status, paused, press } = home();
    await paused();
    advance(minute);
    core.state.refusals = 1;
    core.state.done.length = 0;

    expect(await press()).toEqual({ failed: [] });

    expect(core.state.refusals).toBe(0);
    expect(count(core.state.done, "commit")).toBe(1);
    expect(status("ceiling")).toBe("following");
    expect(button()?.active).toBe(true);
    await check();
  });

  it("writes the rows a second after the button's publication went out, if it is still waiting", async () => {
    const { core, advance, button, paused, press } = home();
    await paused();
    advance(minute);
    // The core lists the lights for the press, then takes its time over
    // the button's list.
    let lists = 0;
    let answer = () => {};
    const slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    core.state.beforeDevices = async () => {
      if (++lists === 2) await slow;
    };
    core.state.done.length = 0;

    const pressed = press();
    try {
      await vi.waitFor(() => expect(core.state.done).toContain("commit"), {
        timeout: 3000,
      });
      expect(core.state.done).not.toContain("publish room:office");
    } finally {
      answer();
    }

    expect(await pressed).toEqual({ failed: [] });
    expect(button()?.active).toBe(true);
  });

  it("waits for a light back from offline before the button goes out", async () => {
    const { app, core, advance, check, button, published, press } = home();
    await app.start!(core.ctx, { reason: "started" });
    try {
      await check();
      advance(minute);
      // The desk on a mood, which pauses it, then out of reach: the button
      // is White for the ceiling alone.
      core.set("desk", { colorTemperature: 300, brightness: 40 }, moods);
      await core.changed("desk");
      await vi.waitFor(() =>
        expect(
          (core.state.entities.get("desk/light")?.state as { status: string })
            .status,
        ).toBe("paused"),
      );
      const desk = core.state.devices.find((each) => each.id === "desk")!;
      desk.availability = "offline";
      await core.changed("desk", { availability: "online" });
      await vi.waitFor(() => expect(button()?.active).toBe(true));
      advance(minute);
      // It answers again while the ceiling takes the press's command, which
      // ends its pause once it is followed.
      core.state.beforeCommand = async (device) => {
        if (device !== "ceiling" || desk.availability === "online") return;
        desk.availability = "online";
        await core.changed("desk", { availability: "offline" });
      };
      const shown = published();

      await press();

      await vi.waitFor(() =>
        expect(
          (core.state.entities.get("desk/light")?.state as { status: string })
            .status,
        ).toBe("following"),
      );
      expect(
        shown.filter(([key, state]) => key === "room:office" && !state),
      ).toEqual([]);
      expect(button()?.active).toBe(true);
    } finally {
      core.state.beforeCommand = null;
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("holds a light it set until its row is written, so following it pauses nothing", async () => {
    const { app, core, advance, check, button, status, published, press } =
      home();
    await app.start!(core.ctx, { reason: "started" });
    try {
      await check();
      advance(minute);
      core.set("ceiling", { colorTemperature: 300, brightness: 40 }, moods);
      await core.changed("ceiling");
      await vi.waitFor(() => expect(status("ceiling")).toBe("paused"));
      // Pressed in the same moment as the pause, which only the press's
      // row ends. The desk's command waits, and the app hears of the
      // ceiling's meanwhile.
      let letGo = () => {};
      const held = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      core.state.beforeCommand = async (device) => {
        if (device === "desk") await held;
      };
      const shown = published();

      const pressed = press();
      await vi.waitFor(() =>
        expect(core.state.sent.at(-1)?.device).toBe("ceiling"),
      );
      await core.changed("ceiling");
      letGo();
      expect(await pressed).toEqual({ failed: [] });

      await vi.waitFor(() => expect(status("ceiling")).toBe("following"));
      await new Promise((done) => setTimeout(done, 20));
      expect(shown).not.toContainEqual(["ceiling/light", "paused"]);
      expect(status("ceiling")).toBe("following");
      expect(button()?.active).toBe(true);
    } finally {
      core.state.beforeCommand = null;
      await app.stop!(core.ctx, { reason: "shutdown" });
    }
  });

  it("takes two presses at once one after the other, each in its own commit", async () => {
    const { core, advance, check, button, paused, press } = home();
    await paused();
    advance(minute);
    core.state.done.length = 0;
    const sent = core.state.sent.length;

    expect(await Promise.all([press(), press()])).toEqual([
      { failed: [] },
      { failed: [] },
    ]);

    expect(core.state.sent.length - sent).toBe(4);
    expect(count(core.state.done, "commit")).toBe(2);
    expect(button()?.active).toBe(true);
    await check();
  });

  it("switches off a light that doesn't follow without writing for it", async () => {
    const { core, call, advance, button, paused, press } = home();
    await paused();
    await call("naturalLight.follow", {
      device: "desk",
      capability: "light",
      follow: false,
    });
    core.set("desk", { on: true }, byHand);
    advance(minute);
    core.state.done.length = 0;

    await press();

    expect(core.light("desk").state?.on).toBe(false);
    expect(count(core.state.done, "write followed_lights")).toBe(1);
    expect(button()?.active).toBe(true);
  });
});
