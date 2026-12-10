import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { energyWindowMs, powerWindowMs } from "../src/devices/power-pacing.js";
import { lampsCore, openLive, radio, settled } from "./devices-support.js";

// What a plug draws goes on at the pace a person reads it: a reading that
// matters at once, a burst of small changes as one, the latest, once its
// window ends.

async function meterHome() {
  const home = await lampsCore();
  await radio.add("meter-1", "power", "Washer plug");
  await settled();
  const id = home.core.devices
    .list()
    .find((each) => each.driverName === "Washer plug")!.id;
  const live = await openLive(home.core, home.maya.token);
  const meter = () =>
    home.core.devices
      .get(id)!
      .capabilities.find((each) => each.kind === "power")!.state;
  const told = () =>
    live.messages.filter(
      (message) => message.type === "device" && message.id === id,
    ).length;
  const draws = async (power: number, energy = 12.5) => {
    await radio.press("meter-1", { on: true, power, energy });
    await settled();
  };
  const advance = async (ms: number) => {
    home.core.advance(ms);
    await vi.advanceTimersByTimeAsync(ms);
    await settled();
  };
  return { ...home, id, meter, told, draws, advance };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("what a plug draws", () => {
  it("passes a burst of small changes on as one, the latest once its window ends", async () => {
    const { core, id, meter, told, draws, advance } = await meterHome();
    await draws(1000);
    expect(meter()).toEqual({ power: 1000, energy: 12.5 });
    const seen = core.devices.get(id)!.lastSeenAt;
    const before = told();

    for (const power of [1004.25, 1010.5, 1003.75, 1012]) {
      await advance(1_000);
      await draws(power);
    }
    // Nothing went on: not the reading, not when it was last seen, and no
    // screen heard of it.
    expect(meter()).toEqual({ power: 1000, energy: 12.5 });
    expect(core.devices.get(id)!.lastSeenAt).toBe(seen);
    expect(told()).toBe(before);

    await advance(powerWindowMs - 4_000);
    expect(meter()).toEqual({ power: 1012, energy: 12.5 });
    expect(told()).toBe(before + 1);
    // When it was heard, not when it went on.
    expect(core.devices.get(id)!.lastSeenAt).toBe(
      new Date(core.now().getTime() - (powerWindowMs - 4_000)).toISOString(),
    );
  });

  it("passes a step at once, and drawing nothing to speak of", async () => {
    const { meter, draws, advance } = await meterHome();
    await draws(1000);
    await advance(1_000);
    await draws(1500);
    expect(meter()).toEqual({ power: 1500, energy: 12.5 });
    await advance(1_000);
    await draws(0.4);
    expect(meter()).toEqual({ power: 0.4, energy: 12.5 });
    await advance(1_000);
    await draws(1.6);
    expect(meter()).toEqual({ power: 1.6, energy: 12.5 });
  });

  it("passes the energy it counted alone at most once a minute", async () => {
    const { meter, draws, advance } = await meterHome();
    await draws(0, 12.5);
    await advance(1_000);
    await draws(0, 12.51);
    await advance(powerWindowMs);
    expect(meter()).toEqual({ power: 0, energy: 12.5 });
    await advance(energyWindowMs - powerWindowMs - 1_000);
    expect(meter()).toEqual({ power: 0, energy: 12.51 });
    // A counter that starts again goes on at once.
    await advance(1_000);
    await draws(0, 0.01);
    expect(meter()).toEqual({ power: 0, energy: 0.01 });
  });

  it("holds nothing past the core's stop", async () => {
    const { core, meter, draws, advance } = await meterHome();
    await draws(1000);
    await advance(1_000);
    await draws(1005);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    core.devices.close();
    await advance(powerWindowMs);
    expect(meter()).toEqual({ power: 1000, energy: 12.5 });
  });
});
