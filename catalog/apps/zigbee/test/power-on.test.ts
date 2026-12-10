import { createAppContext, type CoreCalls } from "@meetsanctum/app-sdk";
import { createTestStorage } from "@meetsanctum/app-testkit";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { deviceEntries } from "../src/devices.js";
import { createPowerOn } from "../src/power-on.js";
import { powerOnBefore } from "../src/schema.js";
import { switchExpose, zigbeeDevice } from "./fake-bridge.js";

function setup() {
  const network = new Set(["0x01"]);
  const storage = createTestStorage({
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  onTestFinished(() => storage.close());
  const ctx = createAppContext({
    appId: "sanctum.zigbee",
    actor: { kind: "app", id: "sanctum.zigbee" },
    core: { query: storage.query } as CoreCalls,
  });
  const [found] = deviceEntries([
    zigbeeDevice("0x01", "Fridge plug", [
      switchExpose(),
      {
        type: "enum",
        name: "power_on_behavior",
        property: "power_on_behavior",
        access: 7,
        values: ["off", "on", "previous"],
      },
    ]),
  ]);
  const plug = found!;
  const devices = new Map([[plug.key, plug]]);
  const get = vi.fn<Parameters<typeof createPowerOn>[0]["get"]>();
  const set = vi.fn<Parameters<typeof createPowerOn>[0]["set"]>(
    async (_device, payload) => {
      powerOn.heard(plug, payload);
    },
  );
  const powerOn = createPowerOn({
    ctx,
    device: (key) => devices.get(key),
    isOnNetwork: (key) => network.has(key),
    get,
    set,
    answerMs: 30,
  });
  powerOn.heard(plug, { power_on_behavior: "previous" });
  return {
    powerOn,
    plug,
    devices,
    network,
    get,
    set,
    listed: {
      devices: [
        { key: plug.key, device: "device:0x01", capabilities: ["switch"] },
      ],
    },
    kept: () => ctx.storage.db.select().from(powerOnBefore).all(),
  };
}

describe("confirmed power-on settings", () => {
  it("stops a superseded call after its pending read", async () => {
    const { powerOn, plug, get, set, listed, kept } = setup();
    powerOn.forget(plug.key);
    let reading!: () => void;
    const started = new Promise<void>((resolve) => (reading = resolve));
    let release!: () => void;
    const answer = new Promise<void>((resolve) => (release = resolve));
    get.mockImplementationOnce(async () => {
      reading();
      await answer;
      powerOn.heard(plug, { power_on_behavior: "previous" });
    });

    const first = powerOn.staysOn(listed);
    const superseded = expect(first).rejects.toThrow("superseded");
    await started;
    const latest = powerOn.staysOn({ devices: [] });
    release();

    await superseded;
    await latest;
    expect(set).not.toHaveBeenCalled();
    expect(await kept()).toEqual([]);
  });

  it("finishes a pending write before applying only the newest list", async () => {
    const { powerOn, plug, devices, set, listed, kept } = setup();
    const other = { ...plug, key: "0x02", friendlyName: "Freezer plug" };
    devices.set(other.key, other);
    powerOn.heard(other, { power_on_behavior: "previous" });
    let writing!: () => void;
    const started = new Promise<void>((resolve) => (writing = resolve));
    let release!: () => void;
    const answer = new Promise<void>((resolve) => (release = resolve));
    set.mockImplementationOnce(async () => {
      writing();
      await answer;
      powerOn.heard(plug, { power_on_behavior: "on" });
    });

    const first = powerOn.staysOn({
      devices: [
        ...listed.devices,
        { key: other.key, device: "device:0x02", capabilities: ["switch"] },
      ],
    });
    const superseded = expect(first).rejects.toThrow("superseded");
    await started;
    const queued = powerOn.staysOn(listed);
    const skipped = expect(queued).rejects.toThrow("superseded");
    const latest = powerOn.staysOn({ devices: [] });
    expect(set).toHaveBeenCalledTimes(1);
    release();

    await superseded;
    await skipped;
    await latest;
    expect(set.mock.calls).toEqual([
      [plug, { power_on_behavior: "on" }],
      [plug, { power_on_behavior: "previous" }],
    ]);
    expect(await kept()).toEqual([]);
  });

  it("retries an unconfirmed write instead of caching the requested value", async () => {
    const { powerOn, plug, set, listed, kept } = setup();
    set.mockImplementationOnce(async () => undefined);

    await expect(powerOn.staysOn(listed)).rejects.toThrow(plug.friendlyName);
    expect(await kept()).toEqual([
      { key: plug.key, property: "power_on_behavior", value: "previous" },
    ]);

    await powerOn.staysOn(listed);
    expect(set).toHaveBeenCalledTimes(2);
    await powerOn.staysOn({ devices: [] });
    expect(set).toHaveBeenLastCalledWith(plug, {
      power_on_behavior: "previous",
    });
    expect(await kept()).toEqual([]);
  });

  it("waits for the matching device, property and value", async () => {
    const { powerOn, plug, set, listed } = setup();
    set.mockImplementationOnce(async () => {
      powerOn.heard({ ...plug, key: "0x02" }, { power_on_behavior: "on" });
      powerOn.heard(plug, { state: "ON" });
      powerOn.heard(plug, { power_on_behavior: "off" });
    });

    await expect(powerOn.staysOn(listed)).rejects.toThrow(plug.friendlyName);
    await powerOn.staysOn(listed);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it.each(["unconfirmed", "rejected"])(
    "keeps the original after an %s restoration and retries it",
    async (failure) => {
      const { powerOn, plug, set, listed, kept } = setup();
      await powerOn.staysOn(listed);
      if (failure === "rejected") {
        set.mockRejectedValueOnce(new Error("could not publish"));
      } else {
        set.mockImplementationOnce(async () => undefined);
      }

      await expect(powerOn.staysOn({ devices: [] })).rejects.toThrow(
        plug.friendlyName,
      );
      expect(await kept()).toEqual([
        { key: plug.key, property: "power_on_behavior", value: "previous" },
      ]);

      await powerOn.staysOn({ devices: [] });
      expect(set).toHaveBeenLastCalledWith(plug, {
        power_on_behavior: "previous",
      });
      expect(await kept()).toEqual([]);
    },
  );

  it("sets every plug it can before failing for one that can't say how it starts", async () => {
    const { powerOn, plug, devices, network, get, set, listed, kept } = setup();
    const silent = { ...plug, key: "0x02", friendlyName: "Freezer plug" };
    devices.set(silent.key, silent);
    network.add(silent.key);
    const both = {
      devices: [
        { key: silent.key, device: "device:0x02", capabilities: ["switch"] },
        ...listed.devices,
      ],
    };

    await expect(powerOn.staysOn(both)).rejects.toThrow(
      /could not set how Freezer plug start/,
    );
    expect(get.mock.calls).toEqual([[silent, { power_on_behavior: "" }]]);
    expect(set.mock.calls).toEqual([[plug, { power_on_behavior: "on" }]]);
    expect(await kept()).toEqual([
      { key: plug.key, property: "power_on_behavior", value: "previous" },
    ]);

    // Tried again, only the one that couldn't say is asked.
    await expect(powerOn.staysOn(both)).rejects.toThrow(silent.friendlyName);
    expect(get).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("retries a listed device missing from the bridge", async () => {
    const { powerOn, plug, devices, set, listed } = setup();
    devices.delete(plug.key);
    await expect(powerOn.staysOn(listed)).rejects.toThrow(plug.key);
    expect(set).not.toHaveBeenCalled();

    devices.set(plug.key, plug);
    await powerOn.staysOn(listed);
    expect(set).toHaveBeenCalledWith(plug, { power_on_behavior: "on" });
  });

  it.each([true, false])(
    "retries pending work when a missing device returns, still listed: %s",
    async (stillListed) => {
      const { powerOn, plug, devices, set, listed, kept } = setup();
      await powerOn.staysOn(listed);
      devices.delete(plug.key);
      powerOn.forget(plug.key);
      const requested = stillListed ? listed : { devices: [] };

      await expect(powerOn.staysOn(requested)).rejects.toThrow(plug.key);
      expect(await kept()).toEqual([
        { key: plug.key, property: "power_on_behavior", value: "previous" },
      ]);

      devices.set(plug.key, plug);
      await powerOn.staysOn(requested);
      expect(set).toHaveBeenLastCalledWith(plug, {
        power_on_behavior: stillListed ? "on" : "previous",
      });
      if (stillListed) await powerOn.staysOn({ devices: [] });
      expect(await kept()).toEqual([]);
    },
  );

  it("drops what it kept for a plug that left the network", async () => {
    const { powerOn, plug, devices, network, set, listed, kept } = setup();
    await powerOn.staysOn(listed);
    devices.delete(plug.key);
    network.delete(plug.key);

    await powerOn.staysOn({ devices: [] });
    expect(set).toHaveBeenCalledTimes(1);
    expect(await kept()).toEqual([]);
  });

  it.each([true, false])(
    "ignores a listed plug that left the network, with a saved setting: %s",
    async (saved) => {
      const { powerOn, plug, devices, network, set, listed, kept } = setup();
      if (saved) await powerOn.staysOn(listed);
      devices.delete(plug.key);
      network.delete(plug.key);

      await powerOn.staysOn(listed);
      expect(set).toHaveBeenCalledTimes(saved ? 1 : 0);
      expect(await kept()).toEqual([]);
    },
  );
});
