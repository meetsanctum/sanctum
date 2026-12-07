import { controlPermission, type WorkflowNode } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { call, connect } from "./agents-support.js";
import { lampsCore, radio, settled } from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";
import {
  addWorkflow,
  runByHand,
  runsOf,
  steps,
  trigger,
} from "./workflows-support.js";

// Thermostats in automations and for AI agents: a workflow starts as one
// starts or stops heating, may ask whether one is heating or off, turns its
// heating on or off and heats it to a temperature, which turns it on. An AI
// agent sets one's target within its range, and the household can switch
// that off.

const lightsOn: WorkflowNode = {
  id: "on",
  kind: "step",
  piece: "lights",
  config: { place: { kind: "home" }, to: "on" },
};

type Piece = {
  kind: string;
  app: string | null;
  id: string;
  config: { properties: Record<string, Record<string, unknown>> };
  presets: { title: string; config: object }[];
};

const piecesOf = async (core: TestCore, token: string) =>
  (await get(core, "/api/workflows/pieces", { token })).json() as Piece[];

const presetsOf = async (core: TestCore, token: string, kind: string) =>
  (await piecesOf(core, token))
    .find(
      (each) => each.kind === kind && each.app === null && each.id === "device",
    )!
    .presets.map((preset) => [preset.title, preset.config]);

async function home() {
  const context = await lampsCore({ lampAppId: "sanctum.example" });
  await radio.add("stat-1", "thermostat", "Office thermostat");
  await settled();
  const devices = (
    await get(context.core, "/api/devices", { token: context.maya.token })
  ).json();
  const thermostat = devices.find(
    (each: { driverName: string }) => each.driverName === "Office thermostat",
  ).id as string;
  return { ...context, token: context.maya.token, thermostat };
}

// What the thermostat was sent, oldest first.
const commands = () =>
  radio.received
    .filter((each) => each.command.kind === "thermostat")
    .map((each) => each.command.command as object);

async function say(state: Record<string, unknown>) {
  await radio.press("stat-1", state);
  await settled();
}

describe("the pieces' words for a thermostat", () => {
  it("offer starts and stops heating, is heating and heating is off, and its steps", async () => {
    const { core, token } = await home();

    expect(await presetsOf(core, token, "trigger")).toEqual(
      expect.arrayContaining([
        [
          "Starts heating",
          {
            kind: "thermostat",
            field: "action",
            operator: "equals",
            value: "heating",
            fromKnown: true,
          },
        ],
        [
          "Stops heating",
          {
            kind: "thermostat",
            field: "action",
            operator: "not_equals",
            value: "heating",
            fromKnown: true,
          },
        ],
      ]),
    );
    expect(await presetsOf(core, token, "condition")).toEqual(
      expect.arrayContaining([
        [
          "Is heating",
          { field: "action", operator: "equals", value: "heating" },
        ],
        ["Heating is off", { field: "mode", operator: "equals", value: "off" }],
      ]),
    );
    expect(await presetsOf(core, token, "step")).toEqual(
      expect.arrayContaining([
        ["Turn heating on", { command: { mode: "heat" } }],
        ["Turn heating off", { command: { mode: "off" } }],
      ]),
    );
    const temperature = (await piecesOf(core, token)).find(
      (each) =>
        each.kind === "step" && each.app === null && each.id === "temperature",
    )!;
    expect(temperature).toMatchObject({
      sentence: "Heat {device} to {target}",
      presets: [{ title: "Heat to a temperature", config: { target: 20 } }],
    });
    // The device it names takes a target, and the target is a temperature,
    // which Automations shows in the home's unit.
    expect(temperature.config.properties.device).toMatchObject({
      sends: { mode: "heat", target: 20 },
    });
    expect(temperature.config.properties.target).toMatchObject({
      type: "number",
      temperature: true,
    });
  });
});

describe("a thermostat's trigger", () => {
  async function startsWhen(title: "Starts heating" | "Stops heating") {
    const context = await home();
    const { core, token, thermostat } = context;
    const config = Object.fromEntries(await presetsOf(core, token, "trigger"))[
      title
    ];
    const { id } = await addWorkflow(core, token, {
      graph: steps(
        trigger("stat", "device", {
          device: thermostat,
          capability: "thermostat",
          ...(config as object),
        }),
        lightsOn,
      ),
    });
    const ran = async () => {
      await core.workflows.settled();
      return (await runsOf(core, token, id)).length;
    };
    return { ...context, ran };
  }

  it("starts a workflow as it starts heating, not on each reading", async () => {
    // The fake thermostat comes in heating.
    const { ran } = await startsWhen("Starts heating");
    await say({ action: "idle" });
    expect(await ran()).toBe(0);

    await say({ action: "heating" });
    expect(await ran()).toBe(1);
    await say({ temperature: 19.8 });
    expect(await ran()).toBe(1);
  });

  it("starts a workflow as it stops heating", async () => {
    const { ran } = await startsWhen("Stops heating");
    await say({ temperature: 19.8 });
    expect(await ran()).toBe(0);

    await say({ action: "idle" });
    expect(await ran()).toBe(1);
  });
});

describe("a thermostat's steps", () => {
  async function runs(
    core: TestCore,
    token: string,
    node: Omit<WorkflowNode, "id" | "kind">,
  ) {
    const { id } = await addWorkflow(core, token, {
      graph: steps(trigger("hand", "manual"), {
        id: "step",
        kind: "step",
        ...node,
      }),
    });
    await runByHand(core, token, id);
    await core.workflows.settled();
    const [run] = await runsOf(core, token, id);
    return run!;
  }

  it("turn its heating off and on", async () => {
    const { core, token, thermostat } = await home();
    const step = (mode: "off" | "heat") => ({
      piece: "device",
      config: {
        device: thermostat,
        capability: "thermostat",
        command: { mode },
      },
    });

    expect((await runs(core, token, step("off"))).steps[0]).toMatchObject({
      status: "succeeded",
    });
    expect((await runs(core, token, step("heat"))).steps[0]).toMatchObject({
      status: "succeeded",
    });
    expect(commands()).toEqual([{ mode: "off" }, { mode: "heat" }]);
  });

  it("heat it to a temperature, turning it on", async () => {
    const { core, token, thermostat } = await home();
    await say({ mode: "off" });

    const run = await runs(core, token, {
      piece: "temperature",
      config: { device: thermostat, capability: "thermostat", target: 21.5 },
    });

    expect(run.steps[0]).toMatchObject({ status: "succeeded" });
    expect(commands()).toEqual([{ mode: "heat", heatTarget: 21.5 }]);
  });

  it("refuse a temperature the thermostat doesn't take at save", async () => {
    const { core, token, thermostat } = await home();

    for (const target of [21.3, 35]) {
      const response = await post(
        core,
        "/api/workflows/add",
        {
          name: "Warm",
          graph: steps(trigger("hand", "manual"), {
            id: "warm",
            kind: "step",
            piece: "temperature",
            config: { device: thermostat, capability: "thermostat", target },
          }),
        },
        { token },
      );
      expect(response.statusCode, String(target)).toBe(400);
      expect(response.json().problems).toEqual([
        {
          node: "warm",
          field: "device",
          code: "device_cannot",
          device: thermostat,
        },
      ]);
    }
  });
});

describe("a thermostat's condition", () => {
  it("passes while its heating is off", async () => {
    const { core, token, thermostat } = await home();
    const { id } = await addWorkflow(core, token, {
      graph: {
        version: 1,
        nodes: [
          trigger("hand", "manual"),
          {
            id: "off",
            kind: "condition",
            piece: "device",
            config: {
              device: thermostat,
              capability: "thermostat",
              field: "mode",
              operator: "equals",
              value: "off",
            },
          },
          lightsOn,
        ],
        edges: [
          { from: "hand", to: "off" },
          { from: "off", to: "on" },
        ],
      },
    });
    const lit = async () => {
      await runByHand(core, token, id);
      await core.workflows.settled();
      const [run] = await runsOf(core, token, id);
      return run!.steps.some(
        (step) => step.node === "on" && step.status === "succeeded",
      );
    };

    expect(await lit()).toBe(false);
    await say({ mode: "off" });
    expect(await lit()).toBe(true);
  });
});

describe("a thermostat for AI agents", () => {
  it("takes a target within its range, and none once the household switches it off", async () => {
    const { core, maya, token, thermostat } = await home();
    const agent = core.auth.clients.createAgent({
      name: "Office agent",
      platform: "macos",
      addedBy: { kind: "person", id: maya.person.id },
    });
    const client = await connect(core, agent.token);
    const send = (command: Record<string, unknown>) =>
      call(client, "device_command", {
        device: thermostat,
        capability: "thermostat",
        command,
      });

    expect(await send({ heatTarget: 21 })).toMatchObject({
      isError: false,
      content: {
        device: thermostat,
        kind: "thermostat",
        before: { heatTarget: 20 },
        state: { heatTarget: 21 },
      },
    });
    for (const target of [35, 21.3]) {
      expect(await send({ heatTarget: target }), String(target)).toMatchObject({
        isError: true,
      });
    }
    expect(commands()).toEqual([{ heatTarget: 21 }]);

    await post(
      core,
      "/api/agents/can-use/area",
      { id: controlPermission("thermostat"), on: false },
      { token },
    );
    expect(await send({ heatTarget: 22 })).toMatchObject({ isError: true });
    expect(commands()).toEqual([{ heatTarget: 21 }]);
  });
});
