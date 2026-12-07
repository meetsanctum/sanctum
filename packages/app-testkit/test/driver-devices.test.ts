import { defineApp, type AppContext } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { createDriverCore } from "../src/index.js";

// A driver reads its own devices from the suite's core as from the core's:
// whole, with the keys it registered them by and what it last said of
// their battery, whatever it said after.

describe("the suite's driver devices", () => {
  it("keep inferred heating and cooling until the temperature reaches the target", async () => {
    let context!: AppContext;
    const core = createDriverCore(
      defineApp({
        id: "sanctum.example",
        name: "Devices",
        version: "0.1.0",
        core: "^2.0.0",
        permissions: [{ id: "devices.register", reason: "For the test." }],
        actions: [],
        events: [],
        async start(ctx) {
          context = ctx;
        },
        driver: { command: async () => {} },
      }),
    );
    await core.start();
    await context.devices.register({
      key: "stat",
      name: "Thermostat",
      type: "thermostat",
      capabilities: [
        {
          id: "thermostat",
          kind: "thermostat",
          features: {
            modes: ["off", "heat", "cool", "auto"],
            heat: { min: 5, max: 30, step: 0.5 },
            cool: { min: 16, max: 32, step: 0.5 },
            gap: 2,
          },
        },
      ],
    });

    for (const [temperature, action] of [
      [21, "idle"],
      [20.7, "heating"],
      [20.9, "heating"],
      [21, "idle"],
      [24.2, "idle"],
      [24.3, "cooling"],
      [24.1, "cooling"],
      [24, "idle"],
    ] as const) {
      await context.devices.report({
        key: "stat",
        states: {
          thermostat: {
            mode: "auto",
            temperature,
            heatTarget: 21,
            coolTarget: 24,
            action: null,
          },
        },
      });
      expect(await context.devices.list()).toMatchObject([
        {
          key: "stat",
          capabilities: [{ id: "thermostat", state: { temperature, action } }],
        },
      ]);
    }
  });

  it("are read whole, with their keys and the battery last said", async () => {
    let context!: AppContext;
    const core = createDriverCore(
      defineApp({
        id: "test.devices",
        name: "Devices",
        version: "0.1.0",
        core: "^2.0.0",
        permissions: [{ id: "devices.register", reason: "For the test." }],
        actions: [],
        events: [],
        async start(ctx) {
          context = ctx;
        },
        driver: { command: async () => {} },
      }),
    );
    await core.start();
    await context.devices.register({
      key: "remote",
      name: "Remote",
      type: "light",
      capabilities: [{ id: "light", kind: "light" }],
    });

    await context.devices.report({
      key: "remote",
      battery: 0,
      batteryLow: true,
    });
    await context.devices.report({
      key: "remote",
      states: { light: { on: true } },
    });

    expect(await context.devices.list()).toMatchObject([
      {
        id: "device:remote",
        key: "remote",
        battery: 0,
        batteryLow: true,
        shownAs: null,
        capabilities: [{ id: "light", state: { on: true } }],
      },
    ]);
  });

  it.each([
    { shownAs: "tv", type: "tv" },
    { shownAs: null, type: "media-player" },
  ] as const)("keep the first Show as choice of $shownAs", async (expected) => {
    let context!: AppContext;
    const core = createDriverCore(
      defineApp({
        id: "sanctum.example",
        name: "Devices",
        version: "0.1.0",
        core: "^2.0.0",
        permissions: [{ id: "devices.register", reason: "For the test." }],
        actions: [],
        events: [],
        async start(ctx) {
          context = ctx;
        },
        driver: { command: async () => {} },
      }),
    );
    await core.start();
    const registration = {
      key: "player",
      name: "Player",
      type: "media-player" as const,
      capabilities: [{ id: "media", kind: "media" as const }],
    };

    await context.devices.register({
      ...registration,
      shownAs: expected.shownAs,
    });
    expect(await context.devices.list()).toMatchObject([expected]);

    await context.devices.register({ ...registration, shownAs: "speaker" });
    expect(await context.devices.list()).toMatchObject([expected]);

    await context.devices.register({
      ...registration,
      type: "unknown",
      capabilities: [],
    });
    expect(await context.devices.list()).toMatchObject([
      { type: "unknown", shownAs: null },
    ]);

    await context.devices.register(registration);
    expect(await context.devices.list()).toMatchObject([expected]);
  });

  it("are refused for a type that doesn't fit them, as the core refuses them", async () => {
    let context!: AppContext;
    const core = createDriverCore(
      defineApp({
        id: "test.devices",
        name: "Devices",
        version: "0.1.0",
        core: "^2.0.0",
        permissions: [{ id: "devices.register", reason: "For the test." }],
        actions: [],
        events: [],
        async start(ctx) {
          context = ctx;
        },
        driver: { command: async () => {} },
      }),
    );
    await core.start();

    for (const type of ["light", "unknown"] as const) {
      await expect(
        context.devices.register({
          key: "relay",
          name: "Relay",
          type,
          capabilities: [{ id: "power", kind: "switch" }],
        }),
      ).rejects.toThrow("Registration refused");
    }
    expect(core.refused).toHaveLength(2);
    expect(core.registered.size).toBe(0);
  });
});
