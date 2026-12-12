import {
  attentionOf,
  deviceTypes,
  maintenanceOf,
  onBattery,
  type DeviceInfo,
  type Language,
} from "@meetsanctum/app-sdk";
import { en } from "./driver-words.en";
import { de } from "./driver-words.de";

export const driverWords = { en, de };

// The counts and the list they open use the same conditions, including
// when a device is repaired while the list is open.
export function matchesDriverFilter(
  device: DeviceInfo,
  filter: string | undefined,
  now: number,
) {
  switch (filter) {
    case undefined:
      return true;
    case "attention": {
      const need = maintenanceOf(device, now);
      return (
        attentionOf(device, false).length > 0 ||
        need === "quiet" ||
        need === "battery"
      );
    }
    case "updates":
      return (
        device.firmware?.state === "available" ||
        device.firmware?.state === "failed"
      );
    case "battery":
      return onBattery(device);
    case "firmware":
      return !!device.firmware?.version;
    default:
      return filter === device.type;
  }
}

export function driverFilterTitle(language: Language, filter?: string) {
  const words = driverWords[language];
  switch (filter) {
    case "attention":
    case "battery":
    case "updates":
    case "firmware":
      return words[filter];
    default: {
      const type = deviceTypes.find((t) => t.id === filter);
      return type ? words.type(type.id) : undefined;
    }
  }
}
