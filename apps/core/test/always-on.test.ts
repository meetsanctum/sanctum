import {
  defineApp,
  registerPermission,
  type DeviceInfo,
  type DriverStaysOn,
} from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InstalledApp } from "../src/app-host/installed.js";
import {
  changesAlwaysOn,
  createAlwaysOnHandOut,
} from "../src/app-host/always-on.js";
import { apart, base, running, useCleanUps } from "./app-apart-support.js";
import { claimed, post } from "./support.js";

// A fridge, a freezer or a router starts on after a power cut: the core
// hands each driver that can set how its devices start every one of its
// devices that stays on, as it starts and each time one joins or leaves
// them, and again after a call that failed, less often the longer it fails.

useCleanUps();

const plug = (type: string, capabilities = ["switch"]): DeviceInfo =>
  ({
    id: "device:plug",
    type,
    capabilities: capabilities.map((id) => ({ id, kind: "switch" })),
  }) as unknown as DeviceInfo;

describe("what changes the devices that stay on", () => {
  it("is joining or leaving them, or what switches one", () => {
    expect(changesAlwaysOn(plug("plug"), plug("fridge"))).toBe(true);
    expect(changesAlwaysOn(plug("router"), plug("lamp"))).toBe(true);
    expect(changesAlwaysOn(null, plug("freezer"))).toBe(true);
    expect(changesAlwaysOn(plug("freezer"), null)).toBe(true);
    expect(
      changesAlwaysOn(plug("fridge"), plug("fridge", ["switch", "usb"])),
    ).toBe(true);
    // A report, a new name or a move changes nothing of it.
    expect(changesAlwaysOn(plug("fridge"), plug("fridge"))).toBe(false);
    expect(changesAlwaysOn(plug("plug"), plug("lamp"))).toBe(false);
    expect(changesAlwaysOn(null, plug("plug"))).toBe(false);
  });
});

describe("handing a driver the devices that stay on", () => {
  afterEach(() => vi.useRealTimers());

  function setUp(
    staysOn: (id: string, input: DriverStaysOn) => Promise<void>,
    hooks = ["command", "staysOn"],
    mostMs = 30,
  ) {
    const entry = {
      app: { id: "sanctum.example" },
      manifest: { driver: { hooks } },
      runId: 1,
    } as unknown as InstalledApp;
    let devices = [plug("fridge")];
    const log = vi.fn();
    const handOut = createAlwaysOnHandOut({
      installed: new Map([[entry.app.id, entry]]),
      accepts: () => true,
      devices: {
        ofDriver: () => devices,
        keysOf: () => new Map([["device:plug", "plug"]]),
      },
      staysOn,
      log,
      againMs: 30,
      mostMs,
    });
    return {
      entry,
      handOut,
      log,
      setDevices: (next: DeviceInfo[]) => {
        devices = next;
      },
    };
  }

  const fridge = {
    devices: [{ key: "plug", device: "device:plug", capabilities: ["switch"] }],
  };

  it("hands them over once, and again only when they change", async () => {
    const staysOn = vi.fn(async () => undefined);
    const { handOut, setDevices } = setUp(staysOn);
    handOut.sync();
    await vi.waitFor(() => expect(staysOn).toHaveBeenCalledTimes(1));
    expect(staysOn).toHaveBeenLastCalledWith("sanctum.example", fridge);

    handOut.sync();
    await Promise.resolve();
    expect(staysOn).toHaveBeenCalledTimes(1);

    setDevices([plug("lamp")]);
    handOut.sync();
    await vi.waitFor(() => expect(staysOn).toHaveBeenCalledTimes(2));
    expect(staysOn).toHaveBeenLastCalledWith("sanctum.example", {
      devices: [],
    });
    handOut.close();
  });

  it("hands them over again after a call that failed", async () => {
    const staysOn = vi
      .fn()
      .mockRejectedValueOnce(new Error("not now"))
      .mockResolvedValue(undefined);
    const { handOut } = setUp(staysOn);
    handOut.sync();
    await vi.waitFor(() => expect(staysOn).toHaveBeenCalledTimes(2));
    expect(staysOn).toHaveBeenLastCalledWith("sanctum.example", fridge);
    handOut.close();
  });

  it("logs changed failures and repeats after success or a new run", async () => {
    vi.useFakeTimers();
    const staysOn = vi
      .fn()
      .mockRejectedValueOnce(new Error("not now"))
      .mockRejectedValueOnce(new Error("not now"))
      .mockRejectedValueOnce("unavailable")
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error("unavailable"));
    const { entry, handOut, log, setDevices } = setUp(staysOn);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenLastCalledWith(
      "apps: sanctum.example didn't take in which devices stay on (not now)",
    );

    await vi.advanceTimersByTimeAsync(30);
    expect(staysOn).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenLastCalledWith(
      "apps: sanctum.example didn't take in which devices stay on (unavailable)",
    );

    await vi.advanceTimersByTimeAsync(30);
    expect(staysOn).toHaveBeenCalledTimes(4);
    expect(log).toHaveBeenCalledTimes(2);

    setDevices([]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledTimes(3);

    (entry as { runId: number }).runId = 2;
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledTimes(4);
    handOut.close();
  });

  it("waits twice as long after each failure, and the short wait after a success or a change", async () => {
    vi.useFakeTimers();
    let fails = true;
    const staysOn = vi.fn(async () => {
      if (fails) throw new Error("not now");
    });
    const { handOut, setDevices } = setUp(staysOn, ["command", "staysOn"], 120);
    const calledAt = async (ms: number, times: number) => {
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(staysOn).toHaveBeenCalledTimes(times - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(staysOn).toHaveBeenCalledTimes(times);
    };
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(1);
    await calledAt(30, 2);
    await calledAt(60, 3);
    await calledAt(120, 4);
    await calledAt(120, 5);

    // The same list waits its turn; a changed one is handed over at once.
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(5);
    setDevices([plug("fridge", ["switch", "usb"])]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(6);
    await calledAt(30, 7);
    await calledAt(60, 8);

    fails = false;
    await calledAt(120, 9);
    fails = true;
    setDevices([]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(10);
    await calledAt(30, 11);
    handOut.close();
  });

  it("restores the previous list after a call partly applies and fails", async () => {
    vi.useFakeTimers();
    let startsOn = false;
    const staysOn = vi.fn(async (_id: string, input: DriverStaysOn) => {
      startsOn = input.devices.length > 0;
      if (startsOn) throw new Error("not now");
    });
    const { handOut, setDevices } = setUp(staysOn);
    setDevices([]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(1);
    expect(startsOn).toBe(false);

    setDevices([plug("fridge")]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(staysOn).toHaveBeenCalledTimes(2);
    expect(startsOn).toBe(true);

    setDevices([]);
    handOut.sync();
    await vi.advanceTimersByTimeAsync(30);
    expect(staysOn).toHaveBeenCalledTimes(3);
    expect(staysOn).toHaveBeenLastCalledWith("sanctum.example", {
      devices: [],
    });
    expect(startsOn).toBe(false);
    handOut.close();
  });

  it("hands them all over again to a driver that starts again", async () => {
    const staysOn = vi.fn(async () => undefined);
    const { entry, handOut } = setUp(staysOn);
    handOut.sync();
    await vi.waitFor(() => expect(staysOn).toHaveBeenCalledTimes(1));
    (entry as { runId: number }).runId = 2;
    handOut.sync();
    await vi.waitFor(() => expect(staysOn).toHaveBeenCalledTimes(2));
    expect(staysOn).toHaveBeenLastCalledWith("sanctum.example", fridge);
    handOut.close();
  });

  it("leaves a driver that can't set how its devices start alone", async () => {
    const staysOn = vi.fn(async () => undefined);
    const { handOut } = setUp(staysOn, ["command"]);
    handOut.sync();
    await new Promise((done) => setTimeout(done, 10));
    expect(staysOn).not.toHaveBeenCalled();
    handOut.close();
  });
});

describe("a driver that sets how its devices start", () => {
  const driverApp = (heard: DriverStaysOn[]) =>
    defineApp({
      ...base,
      id: "sanctum.example",
      permissions: [{ id: registerPermission, reason: "For the test." }],
      actions: [],
      start: async (ctx) => {
        await ctx.devices.register({
          key: "plug",
          name: "Kitchen plug",
          type: "plug",
          capabilities: [{ id: "switch", kind: "switch", features: {} }],
        } as never);
        await ctx.devices.report({
          key: "plug",
          availability: "online",
          states: { switch: { on: true } },
        } as never);
      },
      driver: {
        command: async () => undefined,
        staysOn: async (_ctx, staysOn) => {
          heard.push(staysOn);
        },
      },
    });

  it("hears its devices that stay on as it starts and as they change", async () => {
    const heard: DriverStaysOn[] = [];
    const { core } = await apart(driverApp(heard));
    const maya = await claimed(core);
    await running(core, "sanctum.example");
    await vi.waitFor(() => expect(heard).toEqual([{ devices: [] }]));
    const { id } = core.devices.list()[0]!;

    const show = (shownAs: string | null) =>
      post(core, "/api/devices/update", { id, shownAs }, maya);
    expect((await show("fridge")).statusCode).toBe(200);
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    expect(heard[1]).toEqual({
      devices: [{ key: "plug", device: id, capabilities: ["switch"] }],
    });

    // Another of them changes nothing it hears.
    expect((await show("freezer")).statusCode).toBe(200);
    expect((await show(null)).statusCode).toBe(200);
    await vi.waitFor(() => expect(heard).toHaveLength(3));
    expect(heard[2]).toEqual({ devices: [] });
  });
});
