import assert from "node:assert/strict";
import { test } from "node:test";

import { createThermostats } from "../thermostats.js";

const office = "office-thermostat";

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

  await thermostats.command(ctx, bedroom, { mode: "off" });
  await thermostats.tick(ctx);
  assert.deepEqual(reports, [initial]);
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
