import { deviceCategories, type DeviceCategory } from "@meetsanctum/app-sdk";
import { icons, type LucideIcon } from "@meetsanctum/ui-sdk";

// Home's status row and Settings → Devices share this order. Lights leads
// the categories, the one with something to press, followed by Environment
// and Security, as in a room's line of readings. Media comes before
// Buttons. On Home, the Attention tile comes before the categories while
// there's a problem.
export const categoryOrder = [
  "lights",
  "environment",
  "security",
  "switches",
  "media",
  "buttons",
] as const satisfies DeviceCategory[];

// The sidebar is kept short: a category is there when its page answers
// something about the whole home that people come back to check, whether
// lights are on, how warm it is, whether anything is open, what is
// playing. Buttons has nothing to say across the home, so remotes are on
// their rooms' pages and in Settings → Devices instead.
const sidebarCategoryOrder = categoryOrder.filter((id) => id !== "buttons");

export type SidebarCategory = (typeof sidebarCategoryOrder)[number];

/** The categories with standalone pages, in sidebar order. */
export const sidebarCategories = sidebarCategoryOrder.map((id) => ({
  ...deviceCategories.find((each) => each.id === id)!,
  id,
}));

/**
 * A category's icon and colour, for each the SDK lists: the same in the
 * sidebar, on a category's page and in Settings → Devices.
 */
export const categoryLooks: Record<
  DeviceCategory,
  { icon: LucideIcon; colour: string }
> = {
  lights: { icon: icons.Lightbulb, colour: "var(--sun-text)" },
  switches: { icon: icons.Plug, colour: "var(--ember-text)" },
  environment: { icon: icons.Thermometer, colour: "var(--sky-text)" },
  // An open window and someone moving are facts and no warnings, so
  // Security is never red.
  security: { icon: icons.Shield, colour: "var(--iris-text)" },
  media: { icon: icons.TvMinimalPlay, colour: "var(--blossom-text)" },
  buttons: { icon: icons.CircleDot, colour: "var(--graphite-text)" },
};
