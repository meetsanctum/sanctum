import { thermostat as thermostatKind } from "@meetsanctum/app-sdk";

import { climateOf, climateSensors, thermostatNames } from "./home.js";

// The development home's thermostats: each goes by the temperature of its
// room's climate sensor, a little cooler where it sits, and heats while that
// is below its target. They take a mode and a target at once, as a wall
// thermostat does. A command always gets a report, and periodic readings
// go out only when they change.

const features = {
  modes: ["off", "heat"],
  heat: { min: 5, max: 30, step: 0.5 },
};

export function createThermostats() {
  const thermostats = new Map(
    thermostatNames.map(([key, name, room, target, mode]) => [
      key,
      {
        name,
        climate: climateSensors.find((sensor) => sensor.room === room),
        mode,
        heatTarget: target,
      },
    ]),
  );
  const reported = new Map();
  const reporting = new Map();

  function stateOf(thermostat, now) {
    const temperature = thermostat.climate
      ? Math.round(
          (climateOf(thermostat.climate, now).temperature - 0.4) * 10,
        ) / 10
      : null;
    return {
      mode: thermostat.mode,
      temperature,
      heatTarget: thermostat.heatTarget,
      coolTarget: null,
      action:
        thermostat.mode === "heat" &&
        temperature !== null &&
        temperature < thermostat.heatTarget
          ? "heating"
          : "idle",
    };
  }

  async function report(ctx, key, now, periodic = false) {
    const state = stateOf(thermostats.get(key), now);
    const value = JSON.stringify(state);
    const previous = reporting.get(key);
    if (periodic && (previous || reported.get(key) === value)) return;

    // Keep command reports in order with a reading already on its way.
    async function send() {
      await ctx.devices.report({
        key,
        availability: "online",
        states: { thermostat: state },
      });
      reported.set(key, value);
    }
    const pending = previous
      ? previous.catch(() => undefined).then(send)
      : send();
    reporting.set(key, pending);
    try {
      await pending;
    } finally {
      if (reporting.get(key) === pending) reporting.delete(key);
    }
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
        await report(ctx, key, Date.now());
      }
    },
    // A mode, a target or both, at once.
    async command(ctx, key, command) {
      Object.assign(thermostats.get(key), thermostatKind.desired(command));
      await report(ctx, key, Date.now());
    },
    tick(ctx, now = Date.now()) {
      return Promise.all(
        [...thermostats.keys()].map((key) =>
          report(ctx, key, now, true).catch(() => undefined),
        ),
      );
    },
  };
}
