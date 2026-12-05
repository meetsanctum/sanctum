import type { DeclaredType } from "@meetsanctum/app-sdk";

// What a Shelly is, from the firmware's name for it (its `app`), which it
// announces on the network and says of itself: WallDisplay, Plus1, Pro3EM.

/**
 * Its model as Shelly writes it: "Wall Display", "Plus 1", "Pro 3EM",
 * "Mini 1PM G3". A Wall Display's firmware names its version, as
 * WallDisplayV2, which the model leaves out.
 */
export function modelName(app: string): string {
  const name = app
    .trim()
    .replace(/V\d+$/, "")
    // A generation ends the name: Mini 1PM G3.
    .replace(/([A-Z\d])(G\d)$/, "$1 $2")
    // A word starts at a capital after a small letter, and a number after
    // a letter, but a generation's: Wall Display, Plus 1, Pro 3EM.
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/(?<!\s)([A-Za-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ");
  return name.slice(0, 100) || "Shelly";
}

/**
 * Whether it's made to measure the room it's in, as a Wall Display is:
 * the temperature a relay or an energy meter measures is its own, from
 * inside its case, never the room's.
 */
export const measuresRoom = (app: string) => /^WallDisplay/.test(app);

/** What it is, as far as its firmware's name tells, before it's added. */
export function typeOf(app: string): DeclaredType | null {
  if (measuresRoom(app)) return "thermostat";
  if (app.includes("Plug")) return "plug";
  // A 2PM may drive a cover instead of independent relays.
  if (/^(Plus|Pro)2PM(G\d)?$/.test(app)) return null;
  // Shelly's relays: Plus 1, Pro 3, Mini 1 G3 and the like.
  if (/^(Plus|Pro|Mini)\d+(PM)?(G\d)?$/.test(app)) return "switch";
  return null;
}
