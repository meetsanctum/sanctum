// The development home's plugs that measure what they draw: each draws by
// what it powers and how long it has been on, and most count their energy
// from what they had counted when the home started. The printer measures
// without counting, and the star projector doesn't measure at all, so a
// home shows plugs of each. A coffee machine and a finished dishwasher draw
// under a watt, so a plug that is on but uses no power shows too.

const minute = 60_000;

// What each draws while on, in watts, by the minutes since it came on, and
// whether it counts its energy.
const profiles = {
  "tv-plug": {
    counts: true,
    draws: (minutes) => 80 + 6 * Math.sin(Math.floor(minutes) / 3),
  },
  coffee: { counts: true, draws: (minutes) => (minutes < 2 ? 1250 : 0.6) },
  // Heating the water, washing, heating again to dry, then finished.
  dishwasher: {
    counts: true,
    draws: (minutes) =>
      minutes < 12 ? 2050 : minutes < 70 ? 140 : minutes < 85 ? 1900 : 0.4,
  },
  printer: { counts: false, draws: () => 4.2 },
  fan: { counts: true, draws: () => 34 },
  pump: { counts: true, draws: () => 58 },
};

// What each had counted when the home started, in kWh.
const counted = {
  "tv-plug": 182.4,
  coffee: 96.2,
  dishwasher: 412.7,
  fan: 18.9,
  pump: 64.3,
};

const tenth = (value) => Math.round(value * 10) / 10;
const thousandth = (value) => Math.round(value * 1000) / 1000;

export function createMeters() {
  const meters = new Map(
    Object.entries(profiles).map(([key, profile]) => [
      key,
      {
        ...profile,
        onSince: null,
        energy: counted[key] ?? 0,
        // When its energy was last counted up to.
        at: null,
        reported: null,
      },
    ]),
  );

  const drawOf = (meter, now) =>
    meter.onSince === null ? 0 : meter.draws((now - meter.onSince) / minute);

  // Counts its energy up to now at what it drew since it last counted.
  function countTo(meter, now) {
    if (meter.at !== null && meter.onSince !== null) {
      meter.energy += (drawOf(meter, meter.at) * (now - meter.at)) / 3.6e9;
    }
    meter.at = now;
  }

  function stateOf(meter, now) {
    return {
      power: tenth(drawOf(meter, now)),
      ...(meter.counts && { energy: thousandth(meter.energy) }),
    };
  }

  return {
    has: (key) => meters.has(key),
    /** Its meter's capability, where it measures. */
    capabilities(key) {
      const meter = meters.get(key);
      return meter
        ? [{ id: "meter", kind: "power", features: { energy: meter.counts } }]
        : [];
    },
    /** Its switch turned on or off: it draws from now, or stops. */
    switched(key, on, now = Date.now()) {
      const meter = meters.get(key);
      if (!meter) return;
      countTo(meter, now);
      if (on && meter.onSince === null) meter.onSince = now;
      if (!on) meter.onSince = null;
    },
    /** What its meter says now, which a report carries; none where it doesn't measure. */
    state(key, now = Date.now()) {
      const meter = meters.get(key);
      if (!meter) return undefined;
      countTo(meter, now);
      const state = stateOf(meter, now);
      meter.reported = JSON.stringify(state);
      return state;
    },
    /** What each meter that changed since its last report says now. */
    changed(now = Date.now()) {
      return [...meters].flatMap(([key, meter]) => {
        countTo(meter, now);
        const state = stateOf(meter, now);
        const value = JSON.stringify(state);
        if (value === meter.reported) return [];
        meter.reported = value;
        return [{ key, state }];
      });
    },
  };
}
