import assert from "node:assert/strict";
import { test } from "node:test";

import { thermostat } from "@meetsanctum/app-sdk";

import { createThermostats } from "../thermostats.js";

const office = "office-thermostat";

test("registers and reports each in the kind's shape", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const thermostats = createThermostats();
  const registered = [];
  const reports = [];
  const ctx = {
    devices: {
      register: async (device) => registered.push(device),
      report: async (report) => reports.push(report),
    },
  };
  await thermostats.register(ctx);

  assert.equal(registered.length, 4);
  for (const device of registered) {
    const [{ features }] = device.capabilities;
    assert.ok(thermostat.features.safeParse(features).success);
  }
  for (const { states } of reports) {
    assert.ok(thermostat.state.safeParse(states.thermostat).success);
  }
  assert.ok(
    reports.some(({ states }) => states.thermostat.action === "heating"),
  );
});

test("reports a command even when it leaves the thermostat unchanged", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const thermostats = createThermostats();
  const reports = [];
  const ctx = {
    devices: {
      register: async () => {},
      report: async (report) => reports.push(report),
    },
  };
  await thermostats.register(ctx);
  const bedroom = "bedroom-thermostat";
  const initial = reports.find(({ key }) => key === bedroom);
  reports.length = 0;

  await thermostats.command(ctx, bedroom, { mode: "auto" });
  await thermostats.tick(ctx);
  assert.deepEqual(reports, [initial]);
});

test("has a cooler and a heat pump that heats and cools across a day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const thermostats = createThermostats();
  const registered = [];
  const reports = [];
  const ctx = {
    devices: {
      register: async (device) => registered.push(device),
      report: async (report) => reports.push(report),
    },
  };
  await thermostats.register(ctx);
  const modesOf = (key) =>
    registered.find((device) => device.key === key).capabilities[0].features
      .modes;
  assert.deepEqual(modesOf("office-thermostat"), ["off", "cool"]);
  assert.deepEqual(modesOf("bedroom-thermostat"), [
    "off",
    "heat",
    "cool",
    "auto",
  ]);

  const hour = 60 * 60 * 1_000;
  for (let at = hour; at <= 24 * hour; at += hour / 4) {
    await thermostats.tick(ctx, at);
  }
  const actions = (key) =>
    new Set(
      reports
        .filter((report) => report.key === key)
        .map(({ states }) => states.thermostat.action),
    );
  assert.deepEqual([...actions("bedroom-thermostat")].sort(), [
    "cooling",
    "heating",
    "idle",
  ]);
  assert.ok(actions("office-thermostat").has("cooling"));
});

test("retries a failed periodic report when its reading stays the same", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const thermostats = createThermostats();
  const reports = [];
  let fail = false;
  const ctx = {
    devices: {
      register: async () => {},
      report: async (report) => {
        if (report.key !== office) return;
        reports.push(report);
        if (fail) {
          fail = false;
          throw new Error("Report failed");
        }
      },
    },
  };
  await thermostats.register(ctx);
  fail = true;
  const later = 6 * 60 * 60 * 1_000;

  await thermostats.tick(ctx, later);
  await thermostats.tick(ctx, later);
  await thermostats.tick(ctx, later);

  assert.equal(reports.length, 3);
  assert.notDeepEqual(reports[1], reports[0]);
  assert.deepEqual(reports[2], reports[1]);
});
