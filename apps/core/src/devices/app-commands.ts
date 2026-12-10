import {
  deviceTypeTraits,
  type CapabilityInfo,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";

import { ActionCallError } from "../app-host/errors.js";

/**
 * Refuses an app's command, from its code or its page, that turns off what
 * stays on, a fridge or a router: a person does that on its page, which
 * asks first, or a workflow the household made. Its own driver still
 * switches it, as its own pages do.
 */
export function refuseTurningOffWhatIsAlwaysOn(
  app: string,
  device: Pick<DeviceInfo, "driver" | "type">,
  capability: Pick<CapabilityInfo, "kind">,
  command: unknown,
) {
  if (
    app !== device.driver &&
    capability.kind === "switch" &&
    typeof command === "object" &&
    command !== null &&
    (command as { on?: unknown }).on === false &&
    deviceTypeTraits(device.type).alwaysOn
  ) {
    throw new ActionCallError("forbidden");
  }
}
