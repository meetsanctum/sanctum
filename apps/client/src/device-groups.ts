import {
  deviceCategories,
  deviceCategoryOfType,
  deviceCategoryTitle,
  type DeviceCategory,
  type DeviceInfo,
  type DeviceType,
  type FoundDevice,
  type Language,
} from "@meetsanctum/app-sdk";

import { categoryOrder } from "./category-looks";
import { devicesWordsIn } from "./devices-settings-words";

// Settings → Devices lists the home's devices by category, each in the one
// category of its type, so a motion sensor that measures is under Security
// alone, and a device no category holds under Unknown Devices, last. Each
// group opens a page of its own with only its devices, and those found on
// the home's network that its app says are of that kind; one whose app
// doesn't say is under Unknown Devices until it's added.

/** The group of the devices no category holds. */
export const unknownGroup = "unknown";

/** A group of Settings → Devices: a category's id, or the unknown one. */
export type DeviceGroup = DeviceCategory | typeof unknownGroup;

/** The group a device of a type is listed in. */
function groupOfType(type: string | null): DeviceGroup {
  return (type && deviceCategoryOfType(type as DeviceType)?.id) || unknownGroup;
}

/** The group a device is listed in. */
export function deviceGroupOf(device: DeviceInfo): DeviceGroup {
  return groupOfType(device.type);
}

/** The group a device found on the network is listed in, by what its app says it is. */
export function foundGroupOf(found: Pick<FoundDevice, "type">): DeviceGroup {
  return groupOfType(found.type);
}

/** A group's title, the category's own, or none for an id it isn't. */
export function deviceGroupTitle(
  language: Language,
  id: string | undefined,
): string | undefined {
  if (id === unknownGroup) return devicesWordsIn(language).unknownDevices;
  const category = deviceCategories.find((each) => each.id === id);
  return category && deviceCategoryTitle(language, category.id);
}

/**
 * The groups that have devices or devices found, in the categories' order
 * with Unknown Devices last, each with its devices and what was found in
 * the order given.
 */
export function deviceGroups(
  language: Language,
  devices: readonly DeviceInfo[],
  found: readonly FoundDevice[] = [],
) {
  const byGroup = new Map<
    DeviceGroup,
    { devices: DeviceInfo[]; found: FoundDevice[] }
  >();
  const of = (group: DeviceGroup) => {
    let listed = byGroup.get(group);
    if (!listed) {
      listed = { devices: [], found: [] };
      byGroup.set(group, listed);
    }
    return listed;
  };
  for (const device of devices) of(deviceGroupOf(device)).devices.push(device);
  for (const each of found) of(foundGroupOf(each)).found.push(each);
  const order = [...categoryOrder, unknownGroup] as const;
  return order.flatMap((id) => {
    const listed = byGroup.get(id);
    return listed
      ? [{ id, title: deviceGroupTitle(language, id)!, ...listed }]
      : [];
  });
}

/**
 * What a group's row says of it: how many of its devices need attention,
 * then how many others have an update, then how many were found to add,
 * then how many it has, where it has any.
 */
export function groupCounts(
  language: Language,
  devices: readonly DeviceInfo[],
  needsAttention: (device: DeviceInfo) => boolean,
  found = 0,
) {
  let attention = 0;
  let updates = 0;
  for (const device of devices) {
    if (needsAttention(device)) attention += 1;
    else if (
      device.firmware?.state === "available" ||
      device.firmware?.state === "failed"
    )
      updates += 1;
  }
  const words = devicesWordsIn(language);
  return {
    attention: attention ? words.needAttention(attention) : null,
    updates: updates ? words.updates(updates) : null,
    found: found ? words.found(found) : null,
    count: devices.length ? words.deviceCount(devices.length) : null,
  };
}
