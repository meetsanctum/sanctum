import type { DriverOptions } from "../src/driver.js";
import { createAppleHomeDevicesApp } from "../src/index.js";

// What the box runs in place of dist/index.js: the app with a test's timings,
// which the testkit puts ahead of the bundle, and no chance in them.

const { appOptions } = globalThis as { appOptions?: DriverOptions };

export default createAppleHomeDevicesApp({ ...appOptions, random: () => 0.5 });
