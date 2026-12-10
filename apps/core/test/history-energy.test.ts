import { readPermission } from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";

import { lampsCore, radio, settled } from "./devices-support.js";
import { get, type TestCore } from "./support.js";

// A plug that measures: History keeps what it draws as a mean every 5
// minutes and an hour, and its energy as how fast its count rose, so a
// day's kWh adds up from the hours whatever the plug's count did.

const minute = 60_000;

async function meterHome() {
  const home = await lampsCore();
  await radio.add("meter-1", "power", "Washer plug");
  await settled();
  const devices = (
    await get(home.core, "/api/devices", { token: home.maya.token })
  ).json() as { id: string; driverName: string; capabilities: unknown[] }[];
  const meter = devices.find((each) => each.driverName === "Washer plug")!;
  return { ...home, meter };
}

async function draws(core: TestCore, power: number, energy: number) {
  await radio.press("meter-1", { power, energy });
  await settled();
  core.advance(0);
}

it("is a plug's switch and its meter, which apps read with their own permission", async () => {
  const { meter } = await meterHome();
  expect(meter.capabilities).toEqual([
    expect.objectContaining({ id: "power", kind: "switch" }),
    expect.objectContaining({
      id: "meter",
      kind: "power",
      features: { energy: true },
      observed: { power: 0, energy: 12.5 },
    }),
  ]);
  expect(readPermission("power")).toBe("devices.read:power");
});

it("keeps what it draws as a mean and what it used a day, over a reset", async () => {
  const { core, maya, meter } = await meterHome();
  const start = Math.ceil(core.now().getTime() / (60 * minute)) * 60 * minute;
  core.advance(start - core.now().getTime());
  await draws(core, 0, 12.5);
  core.advance(10 * minute);
  await draws(core, 2000, 12.5);
  core.advance(15 * minute);
  await draws(core, 2000, 13);
  core.advance(5 * minute);
  // The plug restarts and counts from zero again.
  await draws(core, 10, 0.25);
  core.advance(29 * minute);
  await draws(core, 0, 0.3);
  core.advance(2 * minute);
  core.history.maintain();

  const params = new URLSearchParams({
    device: meter.id,
    capability: "meter",
    from: new Date(start).toISOString(),
    to: new Date(start + 60 * minute).toISOString(),
    period: "hour",
  });
  const answer = (
    await get(core, `/api/history/statistics?${params}`, {
      token: maya.token,
    })
  ).json();
  const [hour] = answer.fields.energy;
  // 0.5 kWh before the reset, then 0.25 and 0.05 after it.
  expect((hour.mean * hour.seconds) / 3600).toBeCloseTo(0.8, 6);
  const [power] = answer.fields.power;
  expect(power).toMatchObject({ min: 0, max: 2000, seconds: 3600 });
  expect(power.mean).toBeCloseTo((2000 * 20 + 10 * 29) / 60, 6);
});

it("reads what its count goes on from, though it was offline at the start", async () => {
  const { core, maya, meter } = await meterHome();
  const hour =
    Math.ceil((core.now().getTime() + 10 * minute) / (60 * minute)) *
    60 *
    minute;
  core.advance(hour - 2 * minute - core.now().getTime());
  await draws(core, 2000, 20);
  core.advance(minute);
  await radio.unplug("meter-1");
  await settled();
  core.advance(6 * minute);
  // It comes back having counted on.
  radio.gadgets.get("meter-1")!.answers = true;
  await core.devices.report("test.lamps", {
    key: "meter-1",
    availability: "online",
    states: { meter: { power: 2000, energy: 22 } },
  });
  await settled();
  const params = new URLSearchParams({
    device: meter.id,
    capability: "meter",
    from: new Date(hour - 1).toISOString(),
  });
  const answer = (
    await get(core, `/api/history/states?${params}`, { token: maya.token })
  ).json();
  expect(
    answer.states.map((each: { availability: string; state: unknown }) => [
      each.availability,
      each.state,
    ]),
  ).toEqual([
    ["online", { power: 2000, energy: 20 }],
    ["offline", { power: 2000, energy: 20 }],
    ["online", { power: 2000, energy: 22 }],
  ]);
});
