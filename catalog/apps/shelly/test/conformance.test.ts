import { describeDriver } from "@meetsanctum/app-testkit";

import { createShellyApp } from "../src/index.js";
import type { FakeShelly } from "./fake-shelly.js";
import { shelly, timings } from "./homes.js";

// The capability test suite, with a Wall Display for its thermostat and
// sensors and a Plus 1 for its switch, each a fake Shelly replaying the
// home's own, found on the network and added.

const devices = new Map<string, FakeShelly>();

describeDriver({
  app: createShellyApp({ timings }),
  kinds: ["thermostat", "sensor", "switch"],
  async add(kind, core) {
    const device = await shelly(kind === "switch" ? "plus-1" : "wall-display");
    devices.set(device.key, device);
    await core.discovered({ found: [device.sighting()], lost: [] });
    await core.startAdd(device.key);
    return device.key;
  },
  async unplug(key) {
    devices.get(key)!.unplug();
  },
  async tearDown() {
    await Promise.all([...devices.values()].map((device) => device.stop()));
    devices.clear();
  },
});
