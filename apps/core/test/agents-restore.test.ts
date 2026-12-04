import { controlPermission } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { changesKept } from "../src/agents/changes.js";
import { call, done, household } from "./agents-lights-support.js";
import { connect } from "./agents-support.js";
import { command, radio, settled } from "./devices-support.js";

describe("putting an AI agent's change back", () => {
  it.each([
    { hue: 360, saturation: 79.8 },
    { hue: 359.8, saturation: 79.8 },
  ])(
    "confirms and restores a colour reported in whole degrees and percentages (%j)",
    async (set) => {
      const { core, client, lamp } = await household();
      await radio.press("lamp-1", { on: true, brightness: 60 });
      radio.confirms = false;
      const changed = await call(client, "lights", {
        place: {
          kind: "lights",
          lights: [{ device: lamp, capability: "light" }],
        },
        set,
      });
      await radio.press("lamp-1", { hue: 0, saturation: 80 });
      expect(core.devices.get(lamp, {})?.capabilities[0]).toMatchObject({
        sync: "synced",
        state: { hue: 0, saturation: 80 },
      });

      radio.confirms = true;
      const restored = await call(client, "restore", {
        change: changed.content.change,
      });
      expect(restored.content.changed).toMatchObject([
        { result: done, state: { on: true, colorTemperature: 370 } },
      ]);
    },
  );

  it("restores a temperature when the light reports it without a colour mode", async () => {
    const { client, lamp } = await household();
    const changed = await call(client, "lights", {
      place: {
        kind: "lights",
        lights: [{ device: lamp, capability: "light" }],
      },
      set: { colorTemperature: 250 },
    });
    await settled();
    await radio.press("lamp-1", { colorMode: undefined });

    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    expect(restored.content.changed).toMatchObject([
      { result: done, state: { on: false, colorTemperature: 370 } },
    ]);
  });

  it("sends one restore command when two calls ask for the same change", async () => {
    const { client, lamp } = await household();
    const changed = await call(client, "device_command", {
      device: lamp,
      capability: "light",
      command: { on: true },
    });
    await settled();
    const sent = radio.received.length;
    const input = { change: changed.content.change };

    const [first, second] = await Promise.all([
      call(client, "restore", input),
      call(client, "restore", input),
    ]);

    expect(first.content.changed).toMatchObject([{ result: done }]);
    expect(second).toEqual(first);
    expect(radio.received).toHaveLength(sent + 1);
  });

  it("restores a light dimmed to zero by a device command", async () => {
    const { client, core, token, lamp } = await household();
    await command(core, token, lamp, "light", { on: true, brightness: 40 });
    await settled();

    const changed = await call(client, "device_command", {
      device: lamp,
      capability: "light",
      command: { brightness: 0 },
    });
    await settled();
    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    expect(restored.content.changed).toMatchObject([
      { result: done, state: { on: true, brightness: 40 } },
    ]);
  });

  it("leaves a light someone switched off after a brightness command", async () => {
    const { client, core, token, lamp } = await household();
    await command(core, token, lamp, "light", { on: true, brightness: 40 });
    await settled();
    const changed = await call(client, "device_command", {
      device: lamp,
      capability: "light",
      command: { brightness: 60 },
    });
    await settled();
    await radio.press("lamp-1", { on: false });

    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    expect(restored.content.changed).toMatchObject([
      { result: "changed", by: null, state: { on: false, brightness: 60 } },
    ]);
  });

  it("can restore the lights that changed before a command limit was reached", async () => {
    const { client, core, room } = await household({
      agentCommandLimits: { agentPerMinute: 1, homePerMinute: 10 },
    });
    const changed = await call(client, "lights", { place: room, to: "on" });
    await settled();

    expect(changed).toMatchObject({
      isError: true,
      content: {
        error: "limited",
        change: expect.any(String),
        lights: expect.arrayContaining([
          expect.objectContaining({ result: done }),
          expect.objectContaining({ result: "failed", why: "limited" }),
        ]),
      },
    });
    core.advance(61_000);
    const restored = await call(client, "restore", {
      change: changed.content.change,
    });
    expect(restored.content.changed).toMatchObject([
      { result: done, state: { on: false } },
    ]);
  });

  it("returns the same partial restore results when asked again", async () => {
    const { client, core, room } = await household({
      agentCommandLimits: { agentPerMinute: 3, homePerMinute: 10 },
    });
    const changed = await call(client, "lights", { place: room, to: "on" });
    await settled();
    const input = { change: changed.content.change };
    const first = await call(client, "restore", input);
    await settled();
    const sent = radio.received.length;

    expect(first).toMatchObject({
      isError: true,
      content: {
        error: "limited",
        changed: expect.arrayContaining([
          expect.objectContaining({ result: done }),
          expect.objectContaining({ result: "failed", why: "limited" }),
        ]),
      },
    });
    core.advance(61_000);
    expect(await call(client, "restore", input)).toEqual(first);
    expect(radio.received).toHaveLength(sent);
  });

  it("puts lights back as they were, and says the same when asked again", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await command(core, token, lamp, "light", {
      on: true,
      brightness: 40,
      hue: 220,
      saturation: 80,
    });
    await settled();

    const changed = await call(client, "lights", {
      place: room,
      set: { brightness: 100, colorTemperature: 250 },
    });
    await settled();
    const restored = await call(client, "restore", {
      change: changed.content.change,
    });
    await settled();

    expect(restored.isError).toBe(false);
    const byDevice = Object.fromEntries(
      restored.content.changed!.map((item) => [item.device, item]),
    );
    expect(byDevice[lamp]).toMatchObject({
      result: done,
      state: {
        on: true,
        brightness: 40,
        colorMode: "color",
        hue: 220,
        saturation: 80,
      },
    });
    expect(byDevice[reading]).toMatchObject({
      result: done,
      state: { on: false },
    });
    const sent = radio.received.length;
    expect(
      await call(client, "restore", { change: changed.content.change }),
    ).toEqual(restored);
    expect(radio.received).toHaveLength(sent);
  });

  it("leaves a light someone changed since", async () => {
    const { client, room, lamp, reading } = await household();

    const changed = await call(client, "lights", { place: room, to: "on" });
    await settled();
    // Someone turns the reading lamp off at the lamp.
    await radio.press("lamp-2", { on: false });
    await settled();

    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    const byDevice = Object.fromEntries(
      restored.content.changed!.map((item) => [item.device, item]),
    );
    expect(byDevice[reading]).toMatchObject({ result: "changed", by: null });
    expect(byDevice[lamp]).toMatchObject({ result: done });
  });

  it("names an app that changed a light since", async () => {
    const { client, room, lamp } = await household();

    const changed = await call(client, "lights", {
      place: room,
      set: { brightness: 30 },
    });
    await settled();
    await call(client, "sanctum_example_glow", {
      device: lamp,
      brightness: 80,
    });
    await settled();

    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    expect(
      restored.content.changed!.find((item) => item.device === lamp),
    ).toMatchObject({ result: "changed", by: "Example" });
  });

  it("does not attribute a physical brightness change to an app that turned the light on", async () => {
    const { client, room, lamp } = await household();
    const changed = await call(client, "lights", {
      place: room,
      set: { brightness: 30 },
    });
    await settled();
    await call(client, "sanctum_example_glow", { device: lamp });
    await radio.press("lamp-1", { on: true, brightness: 80 });
    await settled();

    const restored = await call(client, "restore", {
      change: changed.content.change,
    });

    expect(restored.content.changed).toContainEqual(
      expect.objectContaining({ device: lamp, result: "changed", by: null }),
    );
  });

  it("says a command still on its way is uncertain", async () => {
    const { client, room, lamp } = await household();
    radio.confirms = false;

    const changed = await call(client, "lights", { place: room, to: "on" });
    const restored = await call(client, "restore", {
      change: changed.content.change,
    });
    radio.confirms = true;

    expect(
      restored.content.changed!.find((item) => item.device === lamp),
    ).toMatchObject({ result: "uncertain" });
  });

  it("puts back a plug switched by a device command", async () => {
    const { client, area, plug } = await household();
    await area(controlPermission("switch"), true);

    const changed = await call(client, "device_command", {
      device: plug,
      capability: "power",
      command: { on: true },
    });
    await settled();
    const restored = await call(client, "restore", {
      change: changed.content.change,
    });
    await settled();

    expect(restored.content.changed).toEqual([
      expect.objectContaining({
        device: plug,
        result: done,
        state: { on: false },
      }),
    ]);
  });

  it("keeps an agent's last changes only, its own only", async () => {
    const { core, client, room, maya } = await household();
    const first = await call(client, "lights", { place: room, to: "on" });
    for (let each = 0; each < changesKept.count; each++) {
      await call(client, "lights", {
        place: room,
        to: each % 2 ? "on" : "off",
      });
      await settled();
    }
    // The lights are off after those, so this one sends something too.
    const last = await call(client, "lights", { place: room, to: "on" });
    expect(last.content.change).toEqual(expect.any(String));
    const other = core.auth.clients.createAgent({
      name: "Claude Code",
      platform: "macos",
      addedBy: { kind: "person", id: maya.person.id },
    });
    const otherClient = await connect(core, other.token);

    for (const [caller, change] of [
      [client, first.content.change],
      [otherClient, last.content.change],
      [client, "not-a-change"],
    ] as const) {
      expect(await call(caller, "restore", { change })).toMatchObject({
        isError: true,
        content: { error: "change_gone" },
      });
    }
  });

  it("forgets changes after an hour", async () => {
    const { core, client, room } = await household();
    const changed = await call(client, "lights", { place: room, to: "on" });

    core.advance(changesKept.ms + 1);

    expect(
      await call(client, "restore", { change: changed.content.change }),
    ).toMatchObject({ isError: true, content: { error: "change_gone" } });
  });

  it("refuses to put back a change whose area was switched off since", async () => {
    const { client, area, room } = await household();
    const changed = await call(client, "lights", { place: room, to: "on" });
    await area(controlPermission("switch"), true);
    await area(controlPermission("light"), false);

    expect(
      await call(client, "restore", { change: changed.content.change }),
    ).toMatchObject({
      isError: true,
      content: { error: "areas_off", areas: [controlPermission("light")] },
    });
  });

  it("refuses a repeat restore after its area is switched off", async () => {
    const { client, area, room } = await household();
    const changed = await call(client, "lights", { place: room, to: "on" });
    await settled();
    const input = { change: changed.content.change };
    expect(await call(client, "restore", input)).toMatchObject({
      isError: false,
    });

    await area(controlPermission("switch"), true);
    await area(controlPermission("light"), false);
    expect(await call(client, "restore", input)).toMatchObject({
      isError: true,
      content: { error: "areas_off", areas: [controlPermission("light")] },
    });
  });
});
