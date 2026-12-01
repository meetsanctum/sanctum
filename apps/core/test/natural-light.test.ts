import { createNaturalLightApp } from "@meetsanctum/natural-light";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import type { AppPackage } from "./runner-apps.js";
import { lampsCore, radio, settled } from "./devices-support.js";
import { deferredDelivery, get, post, type TestCore } from "./support.js";

// Natural Light on the core's own lights, end to end: every light that takes
// a colour temperature follows it by default, it reads who last set a light,
// its check runs as its job, and a light that is off holds the curve's look
// in Devices until anyone switches it on. The panel test app stands in for
// Moods.

const minutes = (count: number) => count * 60_000;

async function naturalLightCore() {
  // The app reads the core's test clock once the core has one.
  let clock = () => new Date();
  const naturalLight: AppPackage = {
    app: createNaturalLightApp({ now: () => clock() }),
    origin: "official",
    migrationsFolder: fileURLToPath(
      new URL(
        "../../../catalog/apps/natural-light/migrations",
        import.meta.url,
      ),
    ),
  };
  const context = await lampsCore({ apps: [naturalLight] });
  const { core, maya } = context;
  clock = core.now;
  await post(
    core,
    "/api/places/home/update",
    {
      timeZone: "Europe/Zurich",
      coordinates: { latitude: 47.3769, longitude: 8.5417 },
    },
    maya,
  );
  return context;
}

function call(core: TestCore, token: string, action: string, input: object) {
  return post(
    core,
    `/api/apps/sanctum.natural-light/actions/${action}`,
    input,
    {
      token,
    },
  );
}

function viaPanel(core: TestCore, token: string, input: object) {
  return post(core, "/api/apps/test.panel/actions/panel.command", input, {
    token,
  });
}

async function lampOf(core: TestCore, token: string, lamp: string) {
  const devices = (await get(core, "/api/devices", { token })).json();
  return devices.find((device: { id: string }) => device.id === lamp)
    .capabilities[0];
}

async function targetOf(core: TestCore, token: string) {
  const entities = (
    await get(core, "/api/entities?app=sanctum.natural-light", { token })
  ).json();
  return entities[0]?.state;
}

// Runs what is due, as the core's 10-second tick does.
async function tick(core: TestCore) {
  core.workflows.tick();
  await core.workflows.settled();
  await settled();
}

// Natural Light takes the lamp in as it sees it, and its first check sets it,
// whichever comes first.
async function takenIn(core: TestCore) {
  core.advance(minutes(5));
  await tick(core);
}

describe("natural light on the core's lights", () => {
  it("takes each room light's look while another light's preset is still waiting", async () => {
    const { core, maya, lamp } = await naturalLightCore();
    await radio.add("desk-1", "light", "Desk");
    await radio.add("shelf-1", "light", "Shelf");
    const ids = [
      lamp,
      ...core.devices
        .list()
        .filter((device) => ["Desk", "Shelf"].includes(device.driverName))
        .map(({ id }) => id),
    ];
    expect(ids).toHaveLength(3);
    const room = await post(
      core,
      "/api/places/rooms/add",
      { name: "Office" },
      maya,
    );
    const roomId = room.json().id as string;
    for (const id of ids) {
      await post(core, "/api/devices/update", { id, roomId }, maya);
    }
    await takenIn(core);
    core.advance(1_000);
    for (const device of ids) {
      const result = await viaPanel(core, maya.token, {
        device,
        capability: "light",
        command: { on: true, brightness: 60, colorTemperature: 153 },
      });
      expect(result.statusCode).toBe(200);
    }
    await expect
      .poll(() =>
        ids.map(
          (id) =>
            core.entities.get("sanctum.natural-light", `${id}/light`)?.state,
        ),
      )
      .toEqual(ids.map(() => expect.objectContaining({ status: "paused" })));

    const release = deferredDelivery();
    const looks = new Set<string>();
    const command = core.devices.command;
    const spy = vi
      .spyOn(core.devices, "command")
      .mockImplementation(async (...args) => {
        const [actor, request] = args;
        if (
          actor.kind === "app" &&
          actor.id === "sanctum.natural-light" &&
          request.whileOn === false &&
          !looks.has(request.device)
        ) {
          looks.add(request.device);
          if (looks.size === 1) await release.promise;
        }
        return command(...args);
      });
    try {
      const switched = await post(
        core,
        "/api/devices/lights",
        {
          place: { kind: "room", id: roomId },
          to: "off",
        },
        maya,
      );
      expect(switched.json()).toMatchObject({ on: false, switched: 3 });
      await expect.poll(() => [...looks].sort()).toEqual([...ids].sort());
    } finally {
      release.resolve();
      spy.mockRestore();
    }
    await expect
      .poll(() => ids.map((id) => core.devices.get(id)?.capabilities[0]?.sync))
      .toEqual(["held", "held", "held"]);
  });

  it("holds the curve for a light that is off, which it follows by default, and it comes back on at it", async () => {
    const { core, maya, lamp } = await naturalLightCore();

    await takenIn(core);
    const target = await targetOf(core, maya.token);
    const { colorTemperature, brightness } = target;

    expect(target).toMatchObject({ status: "following" });
    // The core holds the look of a light that is off: nothing goes out.
    expect(radio.received).toEqual([]);
    expect(await lampOf(core, maya.token, lamp)).toMatchObject({
      sync: "held",
      state: { on: false, brightness, colorTemperature },
      setBy: {
        app: "sanctum.natural-light",
        actor: { kind: "app", id: "sanctum.natural-light" },
      },
    });

    await viaPanel(core, maya.token, {
      device: lamp,
      capability: "light",
      command: { on: true },
    });
    expect(radio.received.at(-1)!.command.command).toEqual({
      on: true,
      brightness,
      colorTemperature,
    });
  });

  it("pauses a light another app set to a look, from its job, until it is switched off", async () => {
    const { core, maya, lamp } = await naturalLightCore();
    await viaPanel(core, maya.token, {
      device: lamp,
      capability: "light",
      command: { on: true },
    });
    await call(core, maya.token, "naturalLight.follow", {
      device: lamp,
      capability: "light",
      follow: true,
    });
    await settled();
    core.advance(1_000);
    await viaPanel(core, maya.token, {
      device: lamp,
      capability: "light",
      command: { brightness: 30, colorTemperature: 400 },
    });
    await settled();
    const sent = radio.received.length;

    core.advance(minutes(10));
    await tick(core);

    expect(await targetOf(core, maya.token)).toMatchObject({
      status: "paused",
    });
    expect(radio.received).toHaveLength(sent);

    await viaPanel(core, maya.token, {
      device: lamp,
      capability: "light",
      command: { on: false },
    });
    await settled();
    core.advance(minutes(5));
    await tick(core);

    expect(await targetOf(core, maya.token)).toMatchObject({
      status: "following",
    });
    // It holds the curve again, which the core keeps without a word to the
    // light: the panel's off is the last thing the radio carried.
    expect(await lampOf(core, maya.token, lamp)).toMatchObject({
      sync: "held",
      setBy: { app: "sanctum.natural-light" },
    });
    expect(radio.received.at(-1)!.command.command).toEqual({ on: false });
    expect(radio.received.at(-1)!.actor).not.toMatchObject({
      id: "sanctum.natural-light",
    });
  });

  it.each(["off", "awaiting confirmation"] as const)(
    "takes a new curve to its lights without its job when the light is %s",
    async (state) => {
      const { core, maya, lamp } = await naturalLightCore();
      // Left out, so having it follow again sets it at once, and the lamp
      // comes on as it remembers itself rather than at the curve.
      await takenIn(core);
      await call(core, maya.token, "naturalLight.follow", {
        device: lamp,
        capability: "light",
        follow: false,
      });
      await settled();
      if (state === "awaiting confirmation") {
        await viaPanel(core, maya.token, {
          device: lamp,
          capability: "light",
          command: { on: true },
        });
        await settled();
        radio.confirms = false;
      }
      await call(core, maya.token, "naturalLight.follow", {
        device: lamp,
        capability: "light",
        follow: true,
      });
      await settled();
      const before = await lampOf(core, maya.token, lamp);
      if (state === "awaiting confirmation") {
        expect(before.sync).toBe("pending");
      }
      const sent = radio.received.length;

      const changed = await post(
        core,
        "/api/apps/sanctum.natural-light/settings/update",
        { lowKelvin: 2700, lowBrightness: 50, highKelvin: 2700 },
        maya,
      );
      expect(changed.statusCode).toBe(200);

      // 2,700 K is 370 mireds, all day with the peak that warm.
      await expect
        .poll(async () => (await lampOf(core, maya.token, lamp)).state)
        .toMatchObject({ on: state !== "off", colorTemperature: 370 });
      expect(before.state.colorTemperature).not.toBe(370);
      // A light that is off holds the look in the core; one being turned
      // on takes it over the radio.
      expect(radio.received).toHaveLength(sent + (state === "off" ? 0 : 1));
      // Its target follows the command, once the light's row is written.
      await expect
        .poll(() => targetOf(core, maya.token))
        .toMatchObject({ status: "following", colorTemperature: 370 });
    },
  );
});
