import { describe, expect, it } from "vitest";

import { command, lampsCore, radio, settled } from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";

// A plug or a switch the household shows as the light it powers: served
// as an on/off light to every screen and to the apps that may read lights,
// while its driver still sees and switches its switch.

const onOffLight = { brightness: false, colorTemperature: null, color: false };

async function plugCore() {
  const home = await lampsCore();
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

  it("is still the switch its driver knows, and a light to the apps that read lights", async () => {
    const { core, plug, show } = await plugCore();
    await show("light");

    expect(core.devices.get(plug, { own: "test.lamps" })).toMatchObject({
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
    const { core, maya } = await lampsCore();
    core.devices.register("test.lamps", {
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
    expect(core.devices.get(id, { own: "test.lamps" })).toMatchObject({
      capabilities: [
        { id: "power", kind: "switch" },
        { id: "ring", kind: "light" },
      ],
    });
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
});
