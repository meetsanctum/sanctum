import { deviceTypes, type DeviceType } from "./device-types.js";
import type { CapabilityKind } from "./devices.js";

// Where a device's parts show: the categories the sidebar lists, a room's
// page has a section for each of, and the home's status reports. A category
// holds capabilities, not devices, so a device shows wherever a part of it
// fits: a motion sensor that measures is under Presence and under
// Environment. A device as a whole is in the one category of its type, so
// a list of devices by category shows each once. Each language's name for
// a category is deviceCategoryTitle's.

type DeviceCategoryDefinition = {
  id: string;
  /** The capabilities it holds, by their kind. */
  holds: readonly { kind: CapabilityKind }[];
};

const categories = [
  { id: "lights", holds: [{ kind: "light" }] },
  { id: "switches", holds: [{ kind: "switch" }] },
  { id: "environment", holds: [{ kind: "sensor" }, { kind: "thermostat" }] },
  { id: "presence", holds: [{ kind: "motion" }] },
  { id: "security", holds: [{ kind: "contact" }] },
  { id: "media", holds: [{ kind: "media" }, { kind: "audio" }] },
  { id: "buttons", holds: [{ kind: "button" }] },
] as const satisfies readonly DeviceCategoryDefinition[];

/** A category of devices: one of the categories' ids. */
export type DeviceCategory = (typeof categories)[number]["id"];

/** Every category, in the order the sidebar and a room's page list them. */
export const deviceCategories: readonly (DeviceCategoryDefinition & {
  id: DeviceCategory;
})[] = categories;

/** The category that holds capabilities of a kind, if one does. */
export function deviceCategoryOf(kind: string) {
  return deviceCategories.find((category) =>
    category.holds.some((each) => each.kind === kind),
  );
}

/**
 * The category a device of this type is in, by the capability its type
 * needs: a motion sensor's is Presence, even one that measures. An unknown
 * device is in none.
 */
export function deviceCategoryOfType(type: DeviceType) {
  const [kind] = deviceTypes.find((each) => each.id === type)?.needs ?? [];
  return kind ? deviceCategoryOf(kind) : undefined;
}
