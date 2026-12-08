import assert from "node:assert/strict";
import { test } from "node:test";

import { power } from "@meetsanctum/app-sdk";

import { createMeters } from "../meters.js";

// The development home's plugs that measure: what each draws while on, and
// the energy it counts, in the power kind's shape.

const minute = 60_000;

test("has plugs that count, one that only measures and one that doesn't", () => {
  const meters = createMeters();
  assert.deepEqual(meters.capabilities("tv-plug"), [
    { id: "meter", kind: "power", features: { energy: true } },
  ]);
  assert.deepEqual(meters.capabilities("printer"), [
    { id: "meter", kind: "power", features: { energy: false } },
  ]);
  assert.deepEqual(meters.capabilities("projector"), []);
  assert.equal(meters.state("projector"), undefined);
  for (const key of ["tv-plug", "coffee", "dishwasher", "printer"]) {
    const features = meters.capabilities(key)[0].features;
    assert.ok(power.features.safeParse(features).success);
    assert.ok(power.state.safeParse(meters.state(key, 0)).success);
  }
});

test("draws while on, counts what it drew, and stops when off", () => {
  const meters = createMeters();
  assert.deepEqual(meters.state("fan", 0), { power: 0, energy: 18.9 });
  meters.switched("fan", true, 0);
  assert.deepEqual(meters.state("fan", minute), { power: 34, energy: 18.901 });
  meters.switched("fan", false, 60 * minute);
  assert.deepEqual(meters.state("fan", 90 * minute), {
    power: 0,
    energy: 18.934,
  });
  assert.deepEqual(meters.state("printer", 0), { power: 0 });
});

test("has a coffee machine that is on but draws under a watt once warm", () => {
  const meters = createMeters();
  meters.switched("coffee", true, 0);
  assert.equal(meters.state("coffee", minute).power, 1250);
  assert.equal(meters.state("coffee", 5 * minute).power, 0.6);
});

test("says only what changed since it last reported", () => {
  const meters = createMeters();
  meters.state("pump", 0);
  assert.deepEqual(
    meters.changed(5_000).filter(({ key }) => key === "pump"),
    [],
  );
  meters.switched("pump", true, 5_000);
  assert.deepEqual(
    meters.changed(10_000).filter(({ key }) => key === "pump"),
    [{ key: "pump", state: { power: 58, energy: 64.3 } }],
  );
  assert.deepEqual(
    meters.changed(15_000).filter(({ key }) => key === "pump"),
    [],
  );
});
