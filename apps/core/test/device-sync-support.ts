import type { CapabilitySync } from "../src/devices/sync.js";

export const offLight: CapabilitySync = {
  kind: "light",
  features: {
    brightness: true,
    colorTemperature: { min: 153, max: 500 },
    color: true,
  },
  observed: {
    on: false,
    brightness: 80,
    colorMode: "temperature",
    colorTemperature: 370,
  },
  desired: null,
  sync: "synced",
};
export const onLight: CapabilitySync = {
  ...offLight,
  observed: { ...offLight.observed, on: true },
};
