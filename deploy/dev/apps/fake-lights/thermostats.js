import { thermostat as thermostatKind } from "@meetsanctum/app-sdk";

import { climateOf, climateSensors, thermostatNames } from "./home.js";

// The development home's thermostats: each goes by the temperature of its
// room's climate sensor, a little cooler where it sits, and heats while that
// is below its target. They take a mode and a target at once, as a wall
// thermostat does, and report only when what they say changes.

const features = {
  modes: ["off", "heat"],
  target: { min: 5, max: 30, step: 0.5 },
};

export function createThermostats() {
  const thermostats = new Map(
    thermostatNames.map(([key, name, room, target, mode]) => [
      key,
      {
        name,
        climate: climateSensors.find((sensor) => sensor.room === room),
        mode,
        target,
      },
    ]),
  );
  const reported = new Map();

  function stateOf(thermostat, now) {
    const current = thermostat.climate
      ? Math.round(
          (climateOf(thermostat.climate, now).temperature - 0.4) * 10,
        ) / 10
      : null;
    return {
      mode: thermostat.mode,
      target: thermostat.target,
      current,
      heating:
        thermostat.mode === "heat" &&
        current !== null &&
        current < thermostat.target,
    };
  }

  async function report(ctx, key, now = Date.now()) {
    const state = stateOf(thermostats.get(key), now);
    const value = JSON.stringify(state);
    if (reported.get(key) === value) return;
    reported.set(key, value);
    await ctx.devices.report({
      key,
      availability: "online",
      states: { thermostat: state },
    });
  }

  return {
    keys: () => thermostats.keys(),
    has: (key) => thermostats.has(key),
    async register(ctx) {
      reported.clear();
      for (const [key, { name }] of thermostats) {
        await ctx.devices.register({
          key,
          name,
          manufacturer: "Sanctum",
          model: "Fake thermostat",
          type: "thermostat",
          capabilities: [{ id: "thermostat", kind: "thermostat", features }],
        });
        await report(ctx, key);
      }
    },
    // A mode, a target or both, at once.
    async command(ctx, key, command) {
      Object.assign(thermostats.get(key), thermostatKind.desired(command));
      await report(ctx, key);
    },
    tick(ctx) {
      for (const key of thermostats.keys()) {
        void report(ctx, key).catch(() => undefined);
      }
    },
  };
}
