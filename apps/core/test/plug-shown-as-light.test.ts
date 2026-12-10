import { defineApp } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { command, lampsCore, radio, settled } from "./devices-support.js";
import { claimed, get, post, testCore, type TestCore } from "./support.js";
import { addWorkflow, runsOf, steps, trigger } from "./workflows-support.js";

// A plug or a switch the household shows as the light it powers: served
// as an on/off light to every screen and to the apps that may read lights,
// while its driver still sees and switches its switch.

const onOffLight = { brightness: false, colorTemperature: null, color: false };

async function plugCore() {
  const home = await lampsCore({ lampAppId: "sanctum.example" });
  const show = (shownAs: string | null) =>
    post(
      home.core,
      "/api/devices/update",
      { id: home.plug, shownAs },
      home.maya,
    );
  return { ...home, show };
}

function deviceOf(core: TestCore, token: string, id: string) {
  return get(core, "/api/devices", { token })
    .then((answer) => answer.json())
    .then((devices) => devices.find((each: { id: string }) => each.id === id));
}

describe("a plug shown as a light", () => {
  it("is an on/off light with its switch's state, and a plug of itself", async () => {
    const { core, maya, plug, show } = await plugCore();

    const shown = await show("light");
    expect(shown.statusCode).toBe(200);
    expect(shown.json()).toMatchObject({
      type: "light",
      shownAs: "light",
      ownType: "plug",
      // Named after what it's shown as, beside the kitchen lamp.
      name: "Light 2",
      capabilities: [
        {
          id: "power",
          kind: "light",
          features: onOffLight,
          state: { on: false },
        },
      ],
    });

    expect((await show(null)).json()).toMatchObject({
      type: "plug",
      shownAs: null,
      ownType: "plug",
      name: "Plug",
      capabilities: [{ id: "power", kind: "switch", features: {} }],
    });
    expect(await deviceOf(core, maya.token, plug)).toMatchObject({
      type: "plug",
    });
  });

  it("turns on and off by a light's commands, which reach its driver as the switch's", async () => {
    const { core, maya, plug, show } = await plugCore();
    await show("light");

    const on = await command(core, maya.token, plug, "power", { on: true });
    expect(on.statusCode).toBe(200);
    await settled();
    expect(
      (await deviceOf(core, maya.token, plug)).capabilities[0],
    ).toMatchObject({ kind: "light", state: { on: true }, sync: "synced" });

    // A brightness of 0 turns it off, as it does a light.
    const off = await command(core, maya.token, plug, "power", {
      brightness: 0,
      transitionSeconds: 1,
    });
    expect(off.statusCode).toBe(200);
    await settled();

    expect(radio.received.map(({ command }) => command)).toEqual([
      expect.objectContaining({
        capability: "power",
        kind: "switch",
        command: { on: true },
      }),
      expect.objectContaining({
        capability: "power",
        kind: "switch",
        command: { on: false },
      }),
    ]);
    expect(
      (await deviceOf(core, maya.token, plug)).capabilities[0].state,
    ).toEqual({ on: false });
  });

  it("refuses what an on/off light can't do, and a switch's command no more", async () => {
    const { core, maya, plug, show } = await plugCore();
    await show("light");

    for (const asked of [
      { brightness: 50 },
      { colorTemperature: 300 },
      { hue: 30, saturation: 50 },
    ]) {
      expect(
        (await command(core, maya.token, plug, "power", asked)).statusCode,
        JSON.stringify(asked),
      ).toBe(400);
    }
    expect(radio.received).toEqual([]);
  });

  it("lets a light-only app control the plug through its action", async () => {
    const { core, maya, plug, show } = await plugCore();
    await show("light");

    const switched = await post(
      core,
      "/api/apps/test.panel/actions/panel.command",
      { device: plug, capability: "power", command: { on: true } },
      maya,
    );

    expect(switched.statusCode).toBe(200);
    expect(switched.json()).toMatchObject({ id: "power", kind: "light" });
    expect(radio.received).toMatchObject([
      { command: { key: "plug-1", kind: "switch", command: { on: true } } },
    ]);
    await settled();
    expect(
      (await deviceOf(core, maya.token, plug)).capabilities[0],
    ).toMatchObject({ kind: "light", state: { on: true }, sync: "synced" });
  });

  it("lets its driver's page command and receive the switch with only switch control", async () => {
    const driver = defineApp({
      id: "sanctum.example",
      name: "Example",
      version: "0.1.0",
      core: "^2.0.0",
      permissions: [
        { id: "devices.register", reason: "For the test.", needed: true },
        { id: "devices.control:switch", reason: "For the test.", needed: true },
      ],
      actions: [],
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
          states: { power: { on: false } },
        });
      },
      driver: {
        async command(ctx, command) {
          expect(command.kind).toBe("switch");
          await ctx.devices.report({
            key: command.key,
            states: { power: command.command },
          });
        },
      },
    });
    const core = await testCore({ apps: [{ app: driver, origin: "system" }] });
    const maya = await claimed(core);
    const plug = core.devices.list()[0]!.id;
    await post(
      core,
      "/api/devices/update",
      { id: plug, shownAs: "light" },
      maya,
    );
    const page = { token: maya.token, headers: { "x-sanctum-app": driver.id } };
    const listed = await get(core, "/api/devices", page);
    expect(listed.json()[0].capabilities[0]).toMatchObject({ kind: "switch" });

    const switched = await post(
      core,
      "/api/devices/command",
      { device: plug, capability: "power", command: { on: true } },
      page,
    );

    expect(switched.statusCode).toBe(200);
    expect(switched.json()).toMatchObject({
      kind: "switch",
      features: {},
      state: { on: true },
    });
    expect(core.devices.get(plug)?.capabilities[0]).toMatchObject({
      kind: "light",
      state: { on: true },
    });
  });

  it("is still the switch its driver knows, and a light to the apps that read lights", async () => {
    const { core, plug, show } = await plugCore();
    await show("light");

    expect(core.devices.get(plug, { own: "sanctum.example" })).toMatchObject({
      type: "light",
      ownType: "plug",
      capabilities: [{ id: "power", kind: "switch", features: {} }],
    });
    expect(core.devices.get(plug, { kinds: new Set(["light"]) })).toMatchObject(
      {
        capabilities: [{ id: "power", kind: "light", features: onOffLight }],
      },
    );
    // An app that may only read switches sees no switch on it now.
    expect(core.devices.get(plug, { kinds: new Set(["switch"]) })).toBeNull();
  });

  it("keeps a light of its own as it is, beside its switch", async () => {
    const { core, maya } = await lampsCore({ lampAppId: "sanctum.example" });
    core.devices.register("sanctum.example", {
      key: "strip-1",
      name: "Lit plug",
      type: "plug",
      capabilities: [
        { id: "power", kind: "switch" },
        { id: "ring", kind: "light" },
      ],
    });
    await settled();
    const { id } = (await get(core, "/api/devices", { token: maya.token }))
      .json()
      .find((each: { driverName: string }) => each.driverName === "Lit plug");
    const shown = await post(
      core,
      "/api/devices/update",
      { id, shownAs: "light" },
      maya,
    );
    expect(shown.json()).toMatchObject({
      type: "light",
      capabilities: [
        { id: "power", kind: "switch" },
        { id: "ring", kind: "light" },
      ],
    });
    expect(core.devices.get(id, { own: "sanctum.example" })).toMatchObject({
      capabilities: [
        { id: "power", kind: "switch" },
        { id: "ring", kind: "light" },
      ],
    });
  });

  it("is the light it is once its driver registers it again as one", async () => {
    const { core, maya, plug, show } = await plugCore();
    await show("light");
    core.devices.register("sanctum.example", {
      key: "plug-1",
      name: "Kettle plug",
      type: "light",
      capabilities: [
        {
          id: "power",
          kind: "light",
          features: { brightness: true, colorTemperature: null, color: false },
        },
      ],
    });
    await settled();

    const light = {
      id: "power",
      kind: "light",
      features: { brightness: true, colorTemperature: null, color: false },
    };
    expect(await deviceOf(core, maya.token, plug)).toMatchObject({
      type: "light",
      ownType: "light",
      capabilities: [light],
    });
    // Its driver sees the light it registered, not a switch.
    expect(core.devices.get(plug, { own: "sanctum.example" })).toMatchObject({
      capabilities: [light],
    });
    const history = await get(
      core,
      `/api/history/states?${new URLSearchParams({ device: plug, capability: "power" })}`,
      { token: maya.token },
    );
    expect(history.json().kind).toBe("light");
  });

  it("keeps one history, whatever it is shown as", async () => {
    const { core, maya, plug, show } = await plugCore();
    const history = () =>
      get(
        core,
        `/api/history/states?${new URLSearchParams({ device: plug, capability: "power" })}`,
        { token: maya.token },
      ).then((answer) => answer.json());

    await command(core, maya.token, plug, "power", { on: true });
    await settled();
    core.advance(60_000);
    await show("light");
    await command(core, maya.token, plug, "power", { on: false });
    await settled();
    core.advance(60_000);
    await show(null);

    const asPlug = await history();
    expect(asPlug.kind).toBe("switch");
    expect(asPlug.states.map((each: { state: unknown }) => each.state)).toEqual(
      [{ on: false }, { on: true }, { on: false }],
    );
    await show("light");
    const asLight = await history();
    expect(asLight.kind).toBe("light");
    expect(asLight.states).toEqual(asPlug.states);
  });

  it.each(["switch", "light"])(
    "still fires a %s trigger when the plug turns on after being shown as a light",
    async (kind) => {
      const { core, maya, lamp, plug, show } = await plugCore();
      const { id } = await addWorkflow(core, maya.token, {
        graph: steps(
          trigger("on", "device", {
            device: plug,
            capability: "power",
            kind,
            field: "on",
            operator: "is_on",
          }),
          {
            id: "lamp-on",
            kind: "step",
            piece: "device",
            config: {
              device: lamp,
              capability: "light",
              command: { on: true },
            },
          },
        ),
      });

      expect((await show("light")).statusCode).toBe(200);
      await core.workflows.settled();
      expect(await runsOf(core, maya.token, id)).toEqual([]);

      await radio.press("plug-1", { on: true });
      await settled();
      await core.workflows.settled();

      const runs = await runsOf(core, maya.token, id);
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({
        status: "succeeded",
        trigger: {
          nodes: ["on"],
          data: {
            device: plug,
            capability: "power",
            kind: "light",
            before: { on: false },
            after: { on: true },
          },
        },
      });
      expect(core.devices.get(lamp)?.capabilities[0]?.state).toMatchObject({
        on: true,
      });
    },
  );
});
