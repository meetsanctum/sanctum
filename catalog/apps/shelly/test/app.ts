import type { AppDefinition } from "@meetsanctum/app-sdk";
import { boxedDriver } from "@meetsanctum/app-testkit/boxed-driver";
import { fileURLToPath } from "node:url";

import type { DriverOptions } from "../src/driver.js";
import { createShellyApp } from "../src/index.js";

// The app the driver's tests run: its code in this process, or with the box
// program's path in SANCTUM_BOX its bundle in a real box: `pnpm test:box`. That
// leaves one conformance check out, which removes a device while the app
// starts: in a box, as in a container, the app's runner has every call wait
// until the start is over.

const program = process.env.SANCTUM_BOX;

export function testApp(options: DriverOptions): AppDefinition {
  const app = createShellyApp(options);
  if (!program) return app;
  return boxedDriver({
    program,
    packageDir: fileURLToPath(new URL("..", import.meta.url)),
    entry: "test/box-entry.ts",
    options,
    app,
  });
}
