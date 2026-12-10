import { defineAction, defineApp } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { settled } from "./devices-support.js";
import { claimed, post, testCore } from "./support.js";
import {
  addWorkflow,
  runByHand,
  runsOf,
  steps,
  trigger,
} from "./workflows-support.js";

// What must stay on, as a fridge, goes off from a person on its page, who
// is asked first, from a workflow the household made, or from its own
// driver: another app, from its code or its page, never turns it off.

// Commands a device by whatever a caller asks, so tests can try what the
// core refuses.
const commandAction = (id: string) =>
  defineAction({
    id,
    title: "Command a device",
    tier: "write",
    input: z.object({
      device: z.string(),
      capability: z.string(),
      command: z.unknown(),
    }),
    output: z.unknown(),
    async run(ctx, input) {
      return ctx.devices.command(input);
    },
  });

const switchControl = [
  { id: "devices.read:switch", reason: "For the test.", needed: true },
  { id: "devices.control:switch", reason: "For the test.", needed: true },
];

const driver = defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "0.1.0",
  core: "^2.0.0",
  permissions: [
    { id: "devices.register", reason: "For the test.", needed: true },
    ...switchControl,
  ],
  actions: [commandAction("example.command")],
  events: [],
  async start(ctx) {
    await ctx.devices.register({
      key: "plug",
      name: "Plug",
      type: "plug",
      capabilities: [{ id: "power", kind: "switch" }],
    });
    await ctx.devices.report({
      key: "plug",
      availability: "online",
      states: { power: { on: true } },
    });
  },
  driver: {
    async command(ctx, command) {
      await ctx.devices.report({
        key: command.key,
        states: { power: command.command },
      });
    },
  },
});

const switches = defineApp({
  id: "sanctum.example.switches",
  name: "Switches",
  version: "0.1.0",
  core: "^2.0.0",
  permissions: switchControl,
  actions: [commandAction("switches.command")],
  events: [],
});

async function fridgeHome() {
  const core = await testCore({
    apps: [
      { app: driver, origin: "system" },
      { app: switches, origin: "system" },
    ],
  });
  const maya = await claimed(core);
  const fridge = core.devices.list()[0]!.id;
  await post(
    core,
    "/api/devices/update",
    { id: fridge, shownAs: "fridge" },
    maya,
  );
  const off = { device: fridge, capability: "power", command: { on: false } };
  const isOn = () => core.devices.get(fridge)?.capabilities[0]?.state;
  const fromPage = (app: string, body: object) =>
    post(core, "/api/devices/command", body, {
      token: maya.token,
      headers: { "x-sanctum-app": app },
    });
  const fromCode = (app: string, action: string, body: object) =>
    post(core, `/api/apps/${app}/actions/${action}`, body, maya);
  return { core, maya, fridge, off, isOn, fromPage, fromCode };
}

describe("an app turning off what stays on", () => {
  it("is refused from another app's page, which may still turn it on", async () => {
    const { off, isOn, fromPage } = await fridgeHome();

    const refused = await fromPage("sanctum.example.switches", off);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "forbidden" });
    await settled();
    expect(isOn()).toEqual({ on: true });

    const on = await fromPage("sanctum.example.switches", {
      ...off,
      command: { on: true },
    });
    expect(on.statusCode).toBe(200);
  });

  it("is refused from another app's code", async () => {
    const { off, isOn, fromCode } = await fridgeHome();

    const refused = await fromCode(
      "sanctum.example.switches",
      "switches.command",
      off,
    );
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "forbidden" });
    await settled();
    expect(isOn()).toEqual({ on: true });
  });

  it("is its own driver's to do, from its page and its code", async () => {
    const { off, isOn, fromPage, fromCode } = await fridgeHome();

    expect((await fromPage("sanctum.example", off)).statusCode).toBe(200);
    await settled();
    expect(isOn()).toEqual({ on: false });

    await fromPage("sanctum.example", { ...off, command: { on: true } });
    await settled();
    expect(
      (await fromCode("sanctum.example", "example.command", off)).statusCode,
    ).toBe(200);
    await settled();
    expect(isOn()).toEqual({ on: false });
  });

  it("is still the person's on its page, and a workflow's the household made", async () => {
    const { core, maya, fridge, off, isOn } = await fridgeHome();

    expect(
      (await post(core, "/api/devices/command", off, maya)).statusCode,
    ).toBe(200);
    await settled();
    expect(isOn()).toEqual({ on: false });

    await post(
      core,
      "/api/devices/command",
      { ...off, command: { on: true } },
      maya,
    );
    await settled();
    const { id } = await addWorkflow(core, maya.token, {
      graph: steps(trigger("t", "manual"), {
        id: "off",
        kind: "step",
        piece: "device",
        config: { device: fridge, capability: "power", command: { on: false } },
      }),
    });
    expect((await runByHand(core, maya.token, id)).statusCode).toBe(200);
    await core.workflows.settled();
    await settled();
    expect((await runsOf(core, maya.token, id))[0]).toMatchObject({
      status: "succeeded",
    });
    expect(isOn()).toEqual({ on: false });
  });
});
