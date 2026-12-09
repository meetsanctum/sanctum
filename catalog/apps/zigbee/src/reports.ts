import type { AppContext } from "@meetsanctum/app-sdk";

import { contactState } from "./contact.js";
import type { ZigbeeDeviceEntry } from "./devices.js";
import { firmwareOf } from "./firmware.js";
import type { createFirmwareUpdates } from "./firmware-updates.js";
import type { createMotionTiming } from "./motion-timing.js";
import { motionState } from "./motion.js";
import type { createPowerOn } from "./power-on.js";
import { powerReadable, type createPowerPolls } from "./power-polls.js";
import { powerStateOf } from "./power.js";
import type { createHolds, Heard } from "./presses.js";
import { batteryLowOf, batteryOf, sensorState } from "./sensors.js";
import { stateFromPayload } from "./states.js";
import { isRecord, parseJson } from "./values.js";

// What a device's live message tells the core: its state and availability,
// its button presses and releases, and its firmware. A plug that measures
// hears from it too, to know when to ask what it draws (power-polls.ts).
export function createDeviceReporter({
  ctx,
  timing,
  holds,
  firmware,
  polls,
  powerOn,
}: {
  ctx: AppContext;
  timing: ReturnType<typeof createMotionTiming>;
  holds: ReturnType<typeof createHolds>;
  firmware: ReturnType<typeof createFirmwareUpdates>;
  polls: ReturnType<typeof createPowerPolls>;
  powerOn: Pick<ReturnType<typeof createPowerOn>, "heard">;
}) {
  return async (found: ZigbeeDeviceEntry, payload: Buffer) => {
    const raw = parseJson(payload);
    if (!isRecord(raw)) {
      return;
    }
    const device = await timing.said(found, raw);
    powerOn.heard(device, raw);
    const states: Record<string, unknown> = {};
    const heard: { capability: string; heard: NonNullable<Heard> }[] = [];
    for (const capability of device.capabilities) {
      if (capability.kind === "button") {
        const said = holds.heard(device.key, capability, raw);
        if (said) heard.push({ capability: capability.id, heard: said });
        continue;
      }
      if (capability.kind === "motion") {
        const state = motionState(capability, raw, timing.timingOf(device.key));
        if (state) {
          states[capability.id] = state;
          timing.reported(device.key, capability, state);
        }
        continue;
      }
      const state =
        capability.kind === "sensor"
          ? sensorState(capability, raw)
          : capability.kind === "contact"
            ? contactState(capability, raw)
            : capability.kind === "power"
              ? powerStateOf(capability, raw)
              : stateFromPayload(capability, raw);
      if (state) {
        states[capability.id] = state;
      }
    }
    // A plug that can be asked what it draws: which of its switches the
    // message says are on, and what it draws (power-polls.ts). A meter
    // with no switch measures all the time, so it is as one that is on.
    if (powerReadable(device).length > 0) {
      const switches = device.capabilities.some(
        (each) => each.kind === "light" || each.kind === "switch",
      );
      const on = switches
        ? Object.entries(states).flatMap(([id, state]) =>
            isRecord(state) && typeof state.on === "boolean"
              ? [[id, state.on]]
              : [],
          )
        : [["power", true]];
      const said = device.capabilities.find((each) => each.kind === "power");
      const watts = said && states[said.id];
      polls.heard(
        device.key,
        Object.fromEntries(on),
        isRecord(watts) && typeof watts.power === "number"
          ? watts.power
          : undefined,
      );
    }
    // A message from the device means it answers. A battery-powered one
    // says its charge with its state, and some whether it is low.
    const battery = batteryOf(raw);
    const batteryLow = batteryLowOf(raw);
    await ctx.devices.report({
      key: device.key,
      availability: "online",
      states,
      ...(battery === undefined ? {} : { battery }),
      ...(batteryLow === undefined ? {} : { batteryLow }),
    });
    // Each press is said once: Zigbee2MQTT never keeps a device's action
    // in the state it publishes again, and retained messages never get here.
    // A release says the button was let go.
    for (const { capability, heard: said } of heard) {
      await ("press" in said
        ? ctx.devices.press({ key: device.key, capability, action: said.press })
        : ctx.devices.release({ key: device.key, capability }));
    }
    // Zigbee2MQTT publishes what it knows of the firmware with every state.
    const said = firmwareOf(raw.update);
    if (said) {
      await firmware.say(device, said);
    }
  };
}
