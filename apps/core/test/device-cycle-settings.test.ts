import { deviceTypeTraits, type DeviceInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { activity } from "../src/activity/schema.js";
import { cycleRuleOf, shownCycleSettings } from "../src/devices/cycles.js";
import { viewOf } from "../src/devices/views.js";
import { draws, washerHome } from "./cycles-support.js";
import { lampsCore, radio, settled } from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";

// A machine's Running and finished settings: its type's rule, a finished
// line learnt from what it draws while idle, and the household's own
// values in place of either, from its menu in Settings → Devices.

const minute = 60_000;
const washer = deviceTypeTraits("washing-machine").cycle!;

describe("the rule a machine goes by", () => {
  it("is its type's until the household sets its own", () => {
    expect(cycleRuleOf(washer, null, undefined)).toEqual(washer);
    expect(
      cycleRuleOf(washer, { startWatts: 20, finishForMs: 10 * minute }, 1),
    ).toEqual({
      startWatts: 20,
      startForMs: minute,
      finishWatts: 5,
      finishForMs: 10 * minute,
    });
  });

  it("finishes a little above what it draws while idle, under its running line", () => {
    expect(cycleRuleOf(washer, null, 4).finishWatts).toBe(7);
    // Never at or over the line it runs over.
    expect(cycleRuleOf(washer, null, 8).finishWatts).toBe(9);
    expect(cycleRuleOf(washer, null, 9).finishWatts).toBe(9.5);
    // The household's own line wins.
    expect(cycleRuleOf(washer, { finishWatts: 4 }, 8).finishWatts).toBe(4);
  });
});

it.each([
  [null, undefined, false],
  [null, 1, false],
  [null, 6, true],
  [{ startWatts: 4 }, undefined, false],
  [{ startWatts: 4 }, 3, false],
  [{ finishWatts: 8 }, 6, false],
  [{ finishWatts: 40 }, 6, true],
])(
  "identifies a learnt finished line with own %j and standby %s",
  (own, standby, learnt) => {
    expect(
      shownCycleSettings(
        "washing-machine",
        [{ kind: "switch" }, { kind: "power" }],
        own,
        standby === undefined ? null : { state: "idle", since: null, standby },
      )?.learnt,
    ).toBe(learnt);
  },
);

const settingsOf = async (core: TestCore, token: string, id: string) =>
  ((await get(core, "/api/devices", { token })).json() as DeviceInfo[]).find(
    (each) => each.id === id,
  )!.cycleSettings;

it("tells every client a washer's settings, and takes the household's own", async () => {
  const { core, maya, id } = await washerHome();
  expect(await settingsOf(core, maya.token, id)).toEqual({
    startWatts: 10,
    finishWatts: 5,
    finishForMs: 5 * minute,
    learnt: false,
    own: {},
  });

  const set = await post(
    core,
    "/api/devices/cycle-settings",
    { id, finishForMs: 10 * minute },
    { token: maya.token },
  );
  expect(set.statusCode).toBe(200);
  expect((set.json() as DeviceInfo).cycleSettings).toEqual({
    startWatts: 10,
    finishWatts: 5,
    finishForMs: 10 * minute,
    learnt: false,
    own: { finishForMs: 10 * minute },
  });
  expect(
    core.db
      .select()
      .from(activity)
      .all()
      .filter((entry) => entry.action === "device.update")
      .at(-1),
  ).toMatchObject({
    subjectId: id,
    personId: expect.any(String),
    detail: {
      cycleSettings: { finishForMs: 10 * minute },
      capability: "meter",
      capabilityKind: "power",
    },
  });

  // It waits out its own 10 minutes, not its type's 5.
  await draws(2000);
  core.advance(minute);
  await draws(2100);
  core.advance(20 * minute);
  await draws(2);
  core.advance(6 * minute);
  await draws(2.1);
  expect(core.devices.get(id)!.cycle?.state).toBe("running");
  core.advance(4 * minute);
  await draws(2.2);
  expect(core.devices.get(id)!.cycle?.state).toBe("finished");

  // Use defaults: each back to its type's.
  await post(
    core,
    "/api/devices/cycle-settings",
    { id, startWatts: null, finishWatts: null, finishForMs: null },
    { token: maya.token },
  );
  expect((await settingsOf(core, maya.token, id))!.own).toEqual({});
});

it("refuses a finished line at or over its running line, a value out of range, or a device that can't run", async () => {
  const { core, maya, id } = await washerHome();
  const asks = (body: Record<string, unknown>) =>
    post(core, "/api/devices/cycle-settings", body, { token: maya.token });
  expect((await asks({ id, finishWatts: 10 })).statusCode).toBe(400);
  expect((await asks({ id, startWatts: 150 })).statusCode).toBe(400);
  expect((await asks({ id, finishForMs: 90_000 })).statusCode).toBe(400);
  expect((await asks({ id, finishForMs: 61 * minute })).statusCode).toBe(400);
  expect((await settingsOf(core, maya.token, id))!.own).toEqual({});

  // A lower running line takes its type's finished line under it.
  expect((await asks({ id, startWatts: 4 })).statusCode).toBe(200);
  expect(await settingsOf(core, maya.token, id)).toMatchObject({
    startWatts: 4,
    finishWatts: 3,
  });
  expect((await asks({ id, finishWatts: 4 })).statusCode).toBe(400);

  // A plug shown as a plug runs no programme.
  await post(
    core,
    "/api/devices/update",
    { id, shownAs: null },
    { token: maya.token },
  );
  expect((await asks({ id, finishForMs: 10 * minute })).statusCode).toBe(400);
  expect(await settingsOf(core, maya.token, id)).toBeUndefined();
});

it("has a plug that doesn't measure have no settings", async () => {
  const { core, maya } = await lampsCore();
  await radio.add("plug-1", "switch", "Dryer plug");
  await settled();
  const plug = (
    (await get(core, "/api/devices", { token: maya.token })).json() as {
      id: string;
      driverName: string;
    }[]
  ).find((each) => each.driverName === "Dryer plug")!;
  await post(
    core,
    "/api/devices/update",
    { id: plug.id, shownAs: "dryer" },
    { token: maya.token },
  );
  expect(await settingsOf(core, maya.token, plug.id)).toBeUndefined();
});

it("learns what it draws while idle, and finishes a little above it", async () => {
  const { core, maya, id } = await washerHome();
  await draws(6);
  // Not from one reading: from what it held for five minutes.
  expect((await settingsOf(core, maya.token, id))!.finishWatts).toBe(5);
  core.advance(5 * minute);
  await draws(6.1);
  expect((await settingsOf(core, maya.token, id))!.finishWatts).toBe(9);

  await draws(2000);
  core.advance(minute);
  await draws(2100);
  core.advance(40 * minute);
  // Back to its display's 6 W, under its learnt 9 W.
  await draws(6);
  core.advance(5 * minute);
  await draws(6.2);
  expect(core.devices.get(id)!.cycle?.state).toBe("finished");

  // Idle at 1 W for an hour, its line is its type's again.
  core.advance(minute);
  await draws(1);
  core.advance(61 * minute);
  await draws(1.1);
  expect((await settingsOf(core, maya.token, id))!.finishWatts).toBe(5);
});

it("shows its settings only to a view that may see what the plug draws", () => {
  const device = {
    id: "washer",
    driver: "sanctum.example",
    capabilities: [
      { id: "power", kind: "switch" },
      { id: "meter", kind: "power" },
    ],
    cycleSettings: {
      startWatts: 10,
      finishWatts: 5,
      finishForMs: 5 * minute,
      learnt: false,
      own: {},
    },
  } as unknown as DeviceInfo;
  expect(
    viewOf(device, { kinds: new Set(["switch"]) })?.cycleSettings,
  ).toBeUndefined();
  expect(
    viewOf(device, { kinds: new Set(["switch", "power"]) })?.cycleSettings,
  ).toEqual(device.cycleSettings);
});
