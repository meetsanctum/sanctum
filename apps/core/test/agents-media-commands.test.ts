import { controlPermission } from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";

import { call, connect, names } from "./agents-support.js";
import {
  command,
  devicesSeenBy,
  lampsCore,
  radio,
  settled,
} from "./devices-support.js";
import { claimed, post, testCore } from "./support.js";

it("restricts media commands an app sends for an agent", async () => {
  const core = await testCore();
  const maya = await claimed(core);
  const driver = "sanctum.example";
  const { id: device } = core.devices.register(driver, {
    key: "player",
    name: "Player",
    type: "media-player",
    capabilities: [
      {
        id: "media",
        kind: "media",
        features: { power: true, volume: "level" },
      },
    ],
  });
  core.devices.report(driver, {
    key: "player",
    states: { media: { activity: "idle", on: true, volume: 30 } },
  });
  const deliver = vi.spyOn(core.apps, "deliver").mockResolvedValue(undefined);
  const agent = core.auth.clients.createAgent({
    name: "Office agent",
    platform: "macos",
    addedBy: { kind: "person", id: maya.person.id },
  });
  const actor = core.gate.admit(core.auth.clients.authenticate(agent.token)!, {
    tier: "write",
  });
  const send = (command: Record<string, unknown>) =>
    core.devices.command(
      actor,
      { device, capability: "media", command },
      {},
      driver,
    );

  await expect(send({ volume: 40 })).resolves.toMatchObject({
    kind: "media",
  });
  await expect(send({ on: false })).rejects.toMatchObject({
    code: "invalid_request",
  });
  expect(deliver).toHaveBeenCalledTimes(1);

  expect(
    (await command(core, maya.token, device, "media", { on: false }))
      .statusCode,
  ).toBe(200);
  expect(deliver).toHaveBeenCalledTimes(2);
});

it("advertises play, pause, volume and mute as the media commands", async () => {
  const core = await testCore();
  for (const kind of ["light", "thermostat"] as const) {
    core.agentsCanUse.setArea(controlPermission(kind), false, {
      clientId: "client",
    });
  }
  const schema = core.agentTools
    .list()
    .find((tool) => tool.name === "device_command")!.inputSchema;
  const shapes = [
    ["activity", { type: "string", enum: ["playing", "paused"] }],
    ["volume", { type: "integer", minimum: 0, maximum: 100 }],
    ["volumeStep", { type: "string", enum: ["up", "down"] }],
    ["muted", { type: "boolean" }],
  ] as const;

  expect(schema.properties!.command).toEqual({
    anyOf: shapes.map(([property, value]) => ({
      type: "object",
      properties: { [property]: value },
      required: [property],
      additionalProperties: false,
    })),
  });
});

it("plays, pauses and sets a media player's volume, and leaves the rest to people", async () => {
  const { core, maya } = await lampsCore();
  const { token } = maya;
  const agent = core.auth.clients.createAgent({
    name: "Office agent",
    platform: "macos",
    addedBy: { kind: "person", id: maya.person.id },
  });
  const client = await connect(core, agent.token);
  await radio.add("box-1", "media", "Living room box");
  await settled();
  const player = (await devicesSeenBy(core, token)).find(
    (device: { driverName: string }) => device.driverName === "Living room box",
  ).id as string;
  const send = (command: Record<string, unknown>) =>
    call(client, "device_command", {
      device: player,
      capability: "media",
      command,
    });

  const shown = () => radio.gadgets.get("box-1")?.state;
  expect((await call(client, "home_overview")).content.devices).toContainEqual(
    expect.objectContaining({ id: player }),
  );
  for (const [command, state] of [
    [{ volume: 40 }, { volume: 40 }],
    [{ volumeStep: "down" }, { volume: 35 }],
    [{ muted: true }, { muted: true }],
    [{ activity: "playing" }, { activity: "playing" }],
    [{ activity: "paused" }, { activity: "paused" }],
  ] as const) {
    const sent = await send(command);
    expect(sent, JSON.stringify(command)).toMatchObject({
      isError: false,
      content: { device: player, kind: "media" },
    });
    if ("volume" in command) {
      expect(sent.content).toMatchObject({
        before: { volume: 30 },
        state: { volume: 40 },
      });
    }
    // A step of the volume sets no state, so it has none from before.
    expect("before" in sent.content, JSON.stringify(command)).toBe(
      !("volumeStep" in command),
    );
    await settled();
    expect(shown()).toMatchObject(state);
  }
  for (const command of [
    { on: false },
    { playback: "next" },
    { position: 60 },
  ]) {
    expect(await send(command), JSON.stringify(command)).toMatchObject({
      isError: true,
      content: { error: "invalid_input" },
    });
  }
  await post(
    core,
    "/api/agents/can-use/area",
    { id: controlPermission("media"), on: false },
    { token },
  );
  expect(
    (await call(client, "home_overview")).content.devices,
  ).not.toContainEqual(expect.objectContaining({ id: player }));
  expect(await names(client)).toContain("device_command");
  expect(await send({ volume: 20 })).toMatchObject({
    isError: true,
    content: { error: "not_found" },
  });
  expect(shown()).toMatchObject({ volume: 35 });
});
