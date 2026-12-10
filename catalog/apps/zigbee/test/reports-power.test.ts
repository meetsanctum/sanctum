import type { AppContext } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { deviceEntries } from "../src/devices.js";
import { createFirmwareUpdates } from "../src/firmware-updates.js";
import { createMotionTiming } from "../src/motion-timing.js";
import { createPowerPolls } from "../src/power-polls.js";
import { createHolds } from "../src/presses.js";
import { createDeviceReporter } from "../src/reports.js";
import { meterExposes, switchExpose, zigbeeDevice } from "./fake-bridge.js";

// A plug's messages through the reporter to its poll (power-polls.ts):
// which switches are on, kept across messages that say one, and which
// readings are fresh.

describe("power polling through device reports", () => {
  afterEach(() => vi.useRealTimers());

  function reporting(endpoints: string[] = [], meterAlone = false) {
    vi.useFakeTimers();
    const [device] = deviceEntries([
      zigbeeDevice("0x01", "Plug", [
        ...(meterAlone
          ? []
          : endpoints.length
            ? endpoints.map(switchExpose)
            : [switchExpose()]),
        ...meterExposes(),
      ]),
    ]);
    const ctx = {
      devices: { report: vi.fn(async () => undefined) },
      log: vi.fn(),
    } as unknown as AppContext;
    const get = vi.fn(async () => undefined);
    const polls = createPowerPolls({
      device: (key) => (key === device!.key ? device : undefined),
      get,
      log: ctx.log,
    });
    const firmware = createFirmwareUpdates({
      ctx,
      devices: new Map([[device!.key, device!]]),
      send: vi.fn(),
      isOnline: () => true,
      isClosed: () => false,
      checkMs: 1000,
      updateMs: 1000,
    });
    const report = createDeviceReporter({
      ctx,
      polls,
      powerOn: { heard: () => undefined },
      firmware,
      holds: createHolds(),
      timing: createMotionTiming({
        ctx,
        device: () => device,
        request: vi.fn(),
        registerAgain: async () => device,
      }),
    });
    onTestFinished(() => {
      polls.close();
      firmware.close();
    });
    return {
      get,
      forget: () => polls.forget(device!.key),
      say: (payload: Record<string, unknown>) =>
        report(device!, Buffer.from(JSON.stringify(payload))),
    };
  }

  it.each([
    { voltage: 230, linkquality: 100 },
    { state: "ON", power: 30 },
    { power: 30 },
  ])(
    "keeps the read deadline through repeated reports of %j",
    async (payload) => {
      const { say, get } = reporting();
      await say({ state: "ON", power: 30 });
      vi.advanceTimersByTime(20_000);
      await say(payload);
      vi.advanceTimersByTime(9999);
      expect(get).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: "0x01" }),
        { power: "", energy: "" },
      );
      // Its answer repeats, so it is asked again a minute later.
      vi.advanceTimersByTime(10_000);
      await say(payload);
      vi.advanceTimersByTime(49_999);
      expect(get).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(get).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps polling until all outlets have reported off", async () => {
    const { say, get } = reporting(["l1", "l2"]);
    await say({ state_l1: "ON", state_l2: "ON", power: 30 });
    vi.advanceTimersByTime(20_000);
    await say({ state_l1: "OFF" });
    await say({ power: 30 });
    vi.advanceTimersByTime(10_000);
    expect(get).toHaveBeenCalledTimes(1);
    await say({ state_l2: "OFF" });
    await say({ power: 0 });
    vi.advanceTimersByTime(60_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("clears remembered outlets when the device is forgotten", async () => {
    const { say, get, forget } = reporting(["l1", "l2"]);
    await say({ state_l1: "ON", state_l2: "ON" });
    forget();
    await say({ state_l1: "OFF" });
    await say({ power: 0 });
    vi.advanceTimersByTime(60_000);
    expect(get).not.toHaveBeenCalled();
    await say({ state_l2: "ON" });
    vi.advanceTimersByTime(30_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("puts the question off when a reading changes", async () => {
    const { say, get } = reporting();
    await say({ state: "ON", power: 30 });
    vi.advanceTimersByTime(20_000);
    await say({ power: 31 });
    vi.advanceTimersByTime(29_999);
    expect(get).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("asks a meter with no switch whenever it is quiet", async () => {
    const { say, get } = reporting([], true);
    await say({ power: 230, energy: 10 });
    vi.advanceTimersByTime(30_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("does not start polling from power alone", async () => {
    const { say, get } = reporting();
    await say({ power: 30 });
    vi.advanceTimersByTime(60_000);
    expect(get).not.toHaveBeenCalled();
  });
});
