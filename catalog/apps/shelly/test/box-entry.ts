import type { DriverOptions } from "../src/driver.js";
import { createShellyApp } from "../src/index.js";

// What the box runs in place of dist/index.js: the app with a test's timings,
// which boxed.ts puts ahead of the bundle.

const { shellyOptions } = globalThis as { shellyOptions?: DriverOptions };

export default createShellyApp(shellyOptions);
