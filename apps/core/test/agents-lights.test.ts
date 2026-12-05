import { turnOnType } from "@meetsanctum/app-sdk";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { done, examplePackage, household } from "./agents-lights-support.js";
import { call, connect } from "./agents-support.js";
import { command, devicesSeenBy, radio, settled } from "./devices-support.js";
import { claimed, post, testCore } from "./support.js";

// What AI agents do with lights: on, off, brighter, dimmer and a set
// brightness, white or colour, each light answered for.

// Each light's result in the answer, by device.
const results = (answer: Awaited<ReturnType<typeof call>>) =>
  Object.fromEntries(
    (answer.content.lights ?? []).map((light) => [
      light.device,
      { result: light.result, why: light.why, state: light.state },
    ]),
  );

describe("AI agents' lights", () => {
  it("does not treat confirmation of a later command as confirmation of the first", async () => {
    const { client, lamp } = await household();
    let receive!: () => void;
    const receiving = new Promise<void>((resolve) => {
      receive = resolve;
    });
    let accept!: () => void;
    const accepted = new Promise<void>((resolve) => {
      accept = resolve;
    });
    const radioCommand = vi
      .spyOn(radio, "carryOut")
      .mockImplementationOnce(() => {
        receive();
        return accepted;
      });
    onTestFinished(() => {
      radioCommand.mockRestore();
    });

    const first = call(client, "lights", {
      place: {
        kind: "lights",
        lights: [{ device: lamp, capability: "light" }],
      },
      set: { brightness: 80 },
    });
    await receiving;
    try {
      await call(client, "device_command", {
        device: lamp,
        capability: "light",
        command: { brightness: 20 },
      });
      await settled();
    } finally {
      accept();
    }

    expect(results(await first)[lamp]).toMatchObject({
      result: "sent",
      state: { brightness: 20 },
    });
  });

  it("dims the lights that are on and leaves those that are off", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await command(core, token, lamp, "light", { on: true, brightness: 50 });
    await settled();

    const answer = await call(client, "lights", { place: room, to: "dimmer" });
    await settled();

    expect(answer.isError).toBe(false);
    expect(results(answer)).toEqual({
      [lamp]: {
        result: done,
        why: undefined,
        state: expect.objectContaining({ brightness: 30 }),
      },
      [reading]: { result: "skipped", why: "off", state: expect.anything() },
    });
    // How a light was before goes with each one sent a command, and only
    // with those.
    const [dimmed, left] = [lamp, reading].map((id) =>
      answer.content.lights!.find(({ device }) => device === id),
    );
    expect(dimmed).toMatchObject({
      before: { on: true, brightness: 50 },
      state: { on: true, brightness: 30 },
    });
    expect(left).not.toHaveProperty("before");
    expect(answer.content).not.toHaveProperty("change");
  });

  it("sets a lit light's brightness alone, and leaves an off one off while one is on", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await command(core, token, lamp, "light", {
      on: true,
      brightness: 50,
      hue: 20,
      saturation: 80,
    });
    await settled();

    const answer = await call(client, "lights", {
      place: room,
      set: { brightness: 100 },
    });
    await settled();

    expect(results(answer)[lamp]).toMatchObject({
      result: done,
      // A colour of its own stays.
      state: { on: true, brightness: 100, colorMode: "color", hue: 20 },
    });
    expect(results(answer)[reading]).toMatchObject({
      result: "skipped",
      why: "off",
      state: { on: false },
    });
  });

  it("brings the room up at a brightness while none of its lights is on", async () => {
    const { core, client, room, lamp, reading } = await household();
    core.entities.publish(examplePackage.app.id, {
      type: turnOnType.id,
      key: "living",
      name: "Living room",
      state: {
        placeId: room.id,
        until: null,
        lights: [
          { device: lamp, capability: "light", state: { on: false } },
          {
            device: reading,
            capability: "light",
            state: { on: true, brightness: 70 },
          },
        ],
      },
    });

    const answer = await call(client, "lights", {
      place: room,
      set: { brightness: 30 },
    });
    await settled();

    expect(results(answer)[lamp]).toMatchObject({
      result: "skipped",
      why: "kept_off",
      state: { on: false },
    });
    expect(results(answer)[reading]).toMatchObject({
      result: done,
      state: { on: true, brightness: 30 },
    });
  });

  it("brings every light to a white, at the level of those that are on", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await command(core, token, lamp, "light", { on: true, brightness: 60 });
    await settled();

    const answer = await call(client, "lights", {
      place: room,
      set: { colorTemperature: 250 },
    });
    await settled();

    expect(answer.content.lights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          device: lamp,
          result: done,
          before: expect.objectContaining({ on: true, brightness: 60 }),
          state: expect.objectContaining({
            on: true,
            brightness: 60,
            colorTemperature: 250,
          }),
        }),
        expect.objectContaining({
          device: reading,
          result: done,
          before: expect.objectContaining({ on: false, brightness: 100 }),
          state: expect.objectContaining({
            on: true,
            brightness: 60,
            colorTemperature: 250,
          }),
        }),
      ]),
    );
  });

  it("brings colour lights to a colour without changing the room's brightness", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await command(core, token, lamp, "light", { on: true, brightness: 60 });
    await settled();

    const answer = await call(client, "lights", {
      place: room,
      set: { hue: 220, saturation: 80 },
    });
    expect(answer.isError).toBe(false);
    for (const light of [lamp, reading]) {
      expect(results(answer)[light]).toMatchObject({
        result: done,
        state: { on: true, brightness: 60, hue: 220, saturation: 80 },
      });
    }
  });

  it("brings colour lights to a colour at the brightness asked", async () => {
    const { core, token, client, room, lamp, reading } = await household();
    await radio.add("plain-1", "light", "Plain light", undefined, {
      brightness: true,
      colorTemperature: null,
      color: false,
    });
    const plain = (await devicesSeenBy(core, token)).find(
      (device: { driverName: string }) => device.driverName === "Plain light",
    ).id as string;
    await post(
      core,
      "/api/devices/update",
      { id: plain, roomId: room.id },
      { token },
    );
    await command(core, token, lamp, "light", { on: true, brightness: 60 });
    await settled();

    const answer = await call(client, "lights", {
      place: room,
      set: { brightness: 100, hue: 220, saturation: 80 },
    });
    await settled();

    expect(answer.content.lights).toContainEqual(
      expect.objectContaining({
        device: plain,
        result: "skipped",
        why: "unsupported",
        ignored: ["color"],
        state: expect.objectContaining({ on: false }),
      }),
    );
    for (const light of [lamp, reading]) {
      expect(results(answer)[light]).toMatchObject({
        result: done,
        state: {
          on: true,
          brightness: 100,
          colorMode: "color",
          hue: 220,
          saturation: 80,
        },
      });
    }
  });

  it("keeps a colour temperature within each light's range", async () => {
    const { client, room, lamp } = await household();

    const answer = await call(client, "lights", {
      place: room,
      set: { colorTemperature: 60 },
    });
    await settled();

    // The lamps go no warmer than 500 mireds and no cooler than 153.
    expect(results(answer)[lamp]).toMatchObject({
      result: done,
      state: { on: true, colorTemperature: 153 },
    });
  });

  it("answers for a light that isn't answering", async () => {
    const { client, room, lamp, reading } = await household();
    await radio.unplug("lamp-2");
    await settled();

    const answer = await call(client, "lights", { place: room, to: "on" });

    expect(results(answer)[reading]).toMatchObject({ result: "offline" });
    expect(results(answer)[lamp]).toMatchObject({ result: done });
  });

  it("takes either to or set, not both", async () => {
    const { client, room } = await household();

    for (const input of [
      { place: room },
      { place: room, to: "on", set: { brightness: 10 } },
      { place: room, set: {} },
      { place: room, set: { hue: 220 } },
      { place: room, set: { hue: 220, saturation: 80, colorTemperature: 250 } },
    ]) {
      expect(await call(client, "lights", input)).toMatchObject({
        isError: true,
        content: { error: "invalid_input" },
      });
    }
    // Saying what to change, so the model can send it again.
    expect(
      (
        await call(client, "lights", {
          place: room,
          to: "on",
          set: { brightness: 10 },
        })
      ).content.message,
    ).toBe(
      "Send `place` with either `to` or `set`, not both. `set` turns the lights on too. Nothing ran.",
    );
    expect(
      (await call(client, "lights", { place: room, to: "up" })).content.message,
    ).toMatch(/^The input isn't what this takes, so nothing ran\. `to`: /u);
  });

  it("takes place and set sent as JSON in text", async () => {
    const { client, room, lamp } = await household();

    const answer = await call(client, "lights", {
      place: JSON.stringify(room),
      set: JSON.stringify({ brightness: 40 }),
    });
    await settled();

    expect(results(answer)[lamp]).toMatchObject({
      result: done,
      state: { on: true, brightness: 40 },
    });
    // Text that isn't JSON is still wrong.
    expect(
      await call(client, "lights", { place: "{room", to: "on" }),
    ).toMatchObject({ isError: true, content: { error: "invalid_input" } });
  });

  it("rejects an out-of-range brightness inside quoted JSON before sending commands", async () => {
    const core = await testCore();
    const { person } = await claimed(core);
    const agent = core.auth.clients.createAgent({
      name: "Office agent",
      platform: "macos",
      addedBy: { kind: "person", id: person.id },
    });
    const client = await connect(core, agent.token);
    const changeLights = vi.spyOn(core.lights, "changeFor");
    onTestFinished(() => changeLights.mockRestore());

    expect(
      await call(client, "lights", {
        place: { kind: "home" },
        set: JSON.stringify({ brightness: 101 }),
      }),
    ).toMatchObject({
      isError: true,
      content: {
        error: "invalid_input",
        message: expect.stringContaining("`set.brightness`:"),
      },
    });
    expect(changeLights).not.toHaveBeenCalled();
  });

  it("gives no state before when nothing was sent", async () => {
    const { client, room, lamp, reading } = await household();

    const answer = await call(client, "lights", { place: room, to: "off" });

    expect(answer.isError).toBe(false);
    expect(answer.content.lights).toHaveLength(2);
    expect(answer.content.lights).toEqual(
      expect.arrayContaining(
        [lamp, reading].map((device) =>
          expect.objectContaining({
            device,
            result: "skipped",
            why: "already",
          }),
        ),
      ),
    );
    for (const light of answer.content.lights!) {
      expect(light).not.toHaveProperty("before");
    }
  });
});
