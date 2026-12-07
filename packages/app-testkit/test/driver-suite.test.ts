import {
  ActionError,
  defineApp,
  takesTarget,
  type AppContext,
  type CapabilityKind,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  createDriverCore,
  describeDriver,
  sampleCommands,
} from "../src/index.js";

// The smallest driver that meets the contract: its devices live in memory
// and answer at once.

type Thing = { kind: CapabilityKind; state: Record<string, unknown> };
const things = new Map<string, Thing>();
let ctx: AppContext | undefined;
// A heat pump with every mode, on steps a float can't hold exactly.
const heat = { min: 5, max: 30, step: 0.29 };
const cool = { min: 16, max: 32, step: 0.29 };
const ranges = { heatTarget: heat, coolTarget: cool };

const memory = defineApp({
  id: "test.memory",
  name: "Memory",
  version: "0.1.0",
  core: "^2.0.0",
  permissions: [{ id: "devices.register", reason: "For the test." }],
  actions: [],
  events: [],
  async start(context) {
    ctx = context;
  },
  async stop() {
    ctx = undefined;
    things.clear();
  },
  driver: {
    async command(_ctx, { key, capability, command }) {
      const thing = things.get(key);
      if (!thing) {
        throw new ActionError("not_found");
      }
      const { transitionSeconds: _, ...fields } = command as Record<
        string,
        unknown
      >;
      if (thing.kind === "thermostat") {
        for (const [field, range] of Object.entries(ranges)) {
          const target = fields[field];
          if (typeof target !== "number") continue;
          if (!takesTarget(range, target)) {
            throw new Error("Unsupported thermostat target");
          }
          fields[field] = Number(target.toFixed(2));
        }
      }
      Object.assign(thing.state, fields);
      if ("colorTemperature" in fields) {
        thing.state.colorMode = "temperature";
      }
      if ("hue" in fields) {
        thing.state.colorMode = "color";
      }
      await ctx!.devices.report({ key, states: { [capability]: thing.state } });
    },
  },
});

async function add(kind: CapabilityKind) {
  const key = `${kind}-${things.size + 1}`;
  if (kind === "thermostat") {
    const state = {
      mode: "heat",
      temperature: null,
      heatTarget: 5,
      coolTarget: 26,
      action: null,
    };
    things.set(key, { kind, state });
    await ctx!.devices.register({
      key,
      name: key,
      type: kind,
      capabilities: [
        {
          id: kind,
          kind,
          features: {
            modes: ["off", "heat", "cool", "auto"],
            heat,
            cool,
            gap: 1,
          },
        },
      ],
    });
    await ctx!.devices.report({
      key,
      availability: "online",
      states: { [kind]: state },
    });
    return key;
  }
  things.set(key, { kind, state: { on: false } });
  if (kind === "button") {
    await ctx!.devices.register({
      key,
      name: key,
      type: "button",
      capabilities: [
        { id: "button", kind, features: { actions: ["single", "double"] } },
      ],
    });
    return key;
  }
  await ctx!.devices.register({
    key,
    name: key,
    type: kind === "light" ? "light" : "switch",
    capabilities: [
      kind === "light"
        ? { id: "light", kind, features: { brightness: true, color: true } }
        : { id: "power", kind: "switch" as const },
    ],
  });
  await ctx!.devices.report({
    key,
    availability: "online",
    states: { [kind === "light" ? "light" : "power"]: { on: false } },
  });
  return key;
}

describeDriver({
  app: memory,
  kinds: ["light", "switch", "button", "thermostat"],
  add,
  async unplug(key) {
    await ctx!.devices.report({ key, availability: "offline" });
  },
  async press(key, action) {
    await ctx!.devices.press({ key, capability: "button", action });
  },
});

it("samples the highest supported thermostat target below the maximum", () => {
  expect(
    sampleCommands("thermostat", {
      modes: ["heat"],
      heat: { min: 5, max: 30, step: 2 },
    }),
  ).toEqual([{ mode: "heat" }, { heatTarget: 29 }, { heatTarget: 5 }]);
});

it("samples each mode and both sides' targets, keeping them the gap apart", () => {
  expect(
    sampleCommands("thermostat", {
      modes: ["off", "heat", "cool", "auto"],
      heat: { min: 7, max: 30, step: 0.5 },
      cool: { min: 16, max: 32, step: 0.5 },
      gap: 3,
    }),
  ).toEqual([
    { mode: "off" },
    { mode: "cool" },
    { mode: "auto" },
    { mode: "heat" },
    { heatTarget: 29 },
    { heatTarget: 7 },
    { coolTarget: 16 },
    { coolTarget: 32 },
  ]);
});

describe("the suite's core", () => {
  it("marks an offline remote online when it presses without a state report", async () => {
    const core = createDriverCore(memory);
    await core.start();
    try {
      const key = await add("button");
      await ctx!.devices.report({ key, availability: "offline" });
      await ctx!.devices.press({ key, capability: "button", action: "single" });
      expect(core.availability.get(key)).toBe("online");
    } finally {
      await core.stop();
    }
  });
  it("refuses what the core would refuse, and remembers it", async () => {
    const core = createDriverCore(memory);
    await core.start();
    const key = await add("light");

    await expect(
      ctx!.devices.report({ key, states: { light: { isOn: true } } }),
    ).rejects.toThrow(/light state refused/);
    await expect(
      ctx!.devices.report({ key: "someone-else", availability: "online" }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(core.refused).toHaveLength(2);
    await core.stop();
  });

  it("refuses a press its button does not declare, and one of no button", async () => {
    const core = createDriverCore(memory);
    await core.start();
    const remote = await add("button");
    const lamp = await add("light");

    await expect(
      ctx!.devices.press({ key: remote, capability: "button", action: "hold" }),
    ).rejects.toThrow(/does not declare hold/);
    await expect(
      ctx!.devices.press({ key: lamp, capability: "light", action: "single" }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(core.presses).toEqual([]);
    expect(core.refused).toHaveLength(2);
    await core.stop();
  });
});

it("keeps samples converted from Fahrenheit within their range and on their steps", () => {
  const range = { min: 10, max: 26.666666666666668, step: 5 / 9 };
  const commands = sampleCommands("thermostat", {
    modes: ["heat"],
    heat: range,
  });
  const targets = commands.flatMap((command) =>
    typeof command.heatTarget === "number" ? [command.heatTarget] : [],
  );
  expect(targets).toHaveLength(2);
  expect(targets[0]).toBe(range.max);
  for (const target of targets) expect(takesTarget(range, target)).toBe(true);
});
