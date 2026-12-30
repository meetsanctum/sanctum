import type { AppDefinition } from "@meetsanctum/app-sdk";

import type { DriverOptions } from "../src/driver.js";
import { createShellyApp } from "../src/index.js";
import { boxedApp } from "./boxed.js";

// The app the driver's tests run: its code in this process, or with the box
// program's path in SANCTUM_BOX its bundle in a real box: `pnpm test:box`. That
// leaves one conformance check out, which removes a device while the app
// starts: in a box, as in a container, the app's runner has every call wait
// until the start is over.

const program = process.env.SANCTUM_BOX;

export const testApp = (options: DriverOptions): AppDefinition =>
  program ? boxedApp(program, options) : createShellyApp(options);
