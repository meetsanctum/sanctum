import { describe, expect, it } from "vitest";

import { capabilityRegistration, power, readPermission } from "../src/index.js";

// What a device draws: a read-only kind, its power in watts and, where it
// counts, its energy in kWh.

describe("the power kind", () => {
  it("takes what a plug draws and, where it counts, its energy", () => {
    expect(power.state.parse({ power: 42.5 })).toEqual({ power: 42.5 });
    expect(power.state.parse({ power: 0, energy: 12.25 })).toEqual({
      power: 0,
      energy: 12.25,
    });
  });

  it("refuses what no household circuit draws, and a count below zero", () => {
    expect(power.state.safeParse({ power: -1 }).success).toBe(false);
    expect(power.state.safeParse({ power: 100_001 }).success).toBe(false);
    expect(power.state.safeParse({ power: 5, energy: -0.1 }).success).toBe(
      false,
    );
    expect(power.state.safeParse({ power: 5, volts: 230 }).success).toBe(false);
  });

  it("is registered counting no energy unless the driver says it does", () => {
    expect(
      capabilityRegistration.parse({ id: "meter", kind: "power" }),
    ).toEqual({ id: "meter", kind: "power", features: { energy: false } });
    expect(
      capabilityRegistration.parse({
        id: "meter",
        kind: "power",
        features: { energy: true },
      }).features,
    ).toEqual({ energy: true });
  });

  it("takes no commands, and is only read", () => {
    expect(power.command.safeParse({ power: 0 }).success).toBe(false);
    expect(power.tier).toBe("read");
    expect(readPermission("power")).toBe("devices.read:power");
  });
});
