import {
  ActionError,
  type DriverCommand,
  type DriverMove,
  type LightCommand,
  type MotionCommand,
  type SwitchCommand,
} from "@meetsanctum/app-sdk";

import type { ZigbeeDeviceEntry } from "./devices.js";
import type { createMotionTiming } from "./motion-timing.js";
import { motionPayload, type MotionMapping } from "./motion.js";
import { commandPayload, movePayload } from "./states.js";

// The commands the core hands the driver for its devices, published on
// <device>/set for the device's report to confirm: a light's or a switch's,
// a motion sensor's settings, and moving a light's brightness while a
// remote is held.

export function createCommands({
  device,
  timing,
  set,
}: {
  /** The device Zigbee2MQTT lists now with this key. */
  device: (key: string) => ZigbeeDeviceEntry | undefined;
  timing: Pick<ReturnType<typeof createMotionTiming>, "set">;
  /** Publishes on the device's <device>/set. */
  set: (
    device: ZigbeeDeviceEntry,
    payload: Record<string, unknown>,
  ) => Promise<void>;
}) {
  // Changes a motion sensor's settings: Zigbee2MQTT's option first, which
  // it may refuse, then the sensor's own on <device>/set, which its report
  // confirms.
  async function setMotion(
    found: ZigbeeDeviceEntry,
    capability: MotionMapping,
    command: MotionCommand,
  ) {
    const { set: payload, option } = motionPayload(capability, command);
    if (option !== null) {
      await timing.set(found, option);
    }
    if (Object.keys(payload).length > 0) {
      await set(found, payload);
    }
  }

  return {
    /**
     * Moves a light's brightness up or down at a rate, or stops it, with
     * Zigbee2MQTT's brightness_move; once stopped, Zigbee2MQTT reads the
     * light back and publishes where it got to.
     */
    async move(move: DriverMove) {
      const found = device(move.key);
      const capability = found?.capabilities.find(
        (each) => each.id === move.capability && each.kind === "light",
      );
      if (!found || capability?.kind !== "light") {
        throw new ActionError(
          "not_found",
          `No Zigbee device ${move.key} with a light ${move.capability}`,
        );
      }
      const payload = movePayload(capability, move.move);
      if (!payload) {
        throw new ActionError(
          "conflict",
          `${found.friendlyName} cannot dim, so it cannot move`,
        );
      }
      await set(found, payload);
    },

    /** Carries out a command the core hands the driver; the device's report confirms it. */
    async command(command: DriverCommand) {
      const found = device(command.key);
      const capability = found?.capabilities.find(
        (each) => each.id === command.capability && each.kind === command.kind,
      );
      // A button, a sensor, a contact sensor and what a plug draws take no
      // commands, and the core sends them none.
      if (
        !found ||
        !capability ||
        capability.kind === "button" ||
        capability.kind === "sensor" ||
        capability.kind === "contact" ||
        capability.kind === "power"
      ) {
        throw new ActionError(
          "not_found",
          `No Zigbee device ${command.key} with a ${command.kind} ${command.capability}`,
        );
      }
      // The capability is of the command's kind (above).
      if (capability.kind === "motion") {
        await setMotion(found, capability, command.command as MotionCommand);
        return;
      }
      await set(
        found,
        commandPayload(
          capability,
          command.command as LightCommand | SwitchCommand,
        ),
      );
    },
  };
}
