import {
  idleWatts,
  type CapabilityInfo,
  type DeviceInfo,
  type Language,
} from "@meetsanctum/app-sdk";

import { devicePageWords } from "./device-page-words";

// What a plug that measures draws, as its page says it after On: "Using
// 42 W", or "Not using power" under a watt, with whatever it powers on
// standby or finished. Nothing while it is off, offline or hasn't said.

type Meter = Extract<CapabilityInfo, { kind: "power" }>;

/** A device's meter, where it measures what it draws. */
export const meterOf = (device: DeviceInfo): Meter | undefined =>
  device.capabilities.find((each): each is Meter => each.kind === "power");

/** What the device draws now, while it is on, in the language given. */
export function powerUseText(
  language: Language,
  device: DeviceInfo,
  on: boolean,
): string | undefined {
  const watts = meterOf(device)?.state?.power;
  if (!on || device.availability === "offline" || watts === undefined) {
    return undefined;
  }
  const words = devicePageWords[language].power;
  return watts < idleWatts ? words.notUsing : words.using(watts);
}
