import type { DeviceType } from "@meetsanctum/app-sdk";
import {
  AirVent,
  CircleDot,
  Coffee,
  createLucideIcon,
  DoorClosed,
  Fan,
  Flame,
  Footprints,
  Heater,
  Lightbulb,
  Plug,
  PlugZap,
  Power,
  Radio,
  Refrigerator,
  Router,
  Speaker,
  Thermometer,
  Tv,
  TvMinimalPlay,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";

import { ContactClosed, WindowClosed } from "@meetsanctum/ui-sdk";

// What a device is, as an icon: its type's, wherever it shows, whether its
// driver says the type or the household shows a plug as it. Four
// appliances Lucide has none for are drawn on its grid in its manner, each
// moving part its own element.

// A box with a drop in it and its tank's line below.
export const Dehumidifier = createLucideIcon("dehumidifier", [
  ["rect", { x: "4", y: "2", width: "16", height: "20", rx: "2", key: "box" }],
  [
    "path",
    {
      d: "M12 7c-1.5 2-2.5 3.3-2.5 4.5a2.5 2.5 0 0 0 5 0C14.5 10.3 13.5 9 12 7Z",
      key: "drop",
    },
  ],
  ["path", { d: "M8 18h8", key: "tank" }],
]);

// A box with its door's edge and a rack of plates.
export const Dishwasher = createLucideIcon("dishwasher", [
  ["rect", { x: "3", y: "2", width: "18", height: "20", rx: "2", key: "box" }],
  ["path", { d: "M3 7h18", key: "panel" }],
  ["path", { d: "M7 12v6", key: "plate-1" }],
  ["path", { d: "M10.5 12v6", key: "plate-2" }],
  ["path", { d: "M14 12v6", key: "plate-3" }],
  ["path", { d: "M17 12v6", key: "plate-4" }],
]);

// A washing machine's box and drum, with warmth rising in the drum.
export const Dryer = createLucideIcon("dryer", [
  ["rect", { x: "3", y: "2", width: "18", height: "20", rx: "2", key: "box" }],
  ["path", { d: "M3 6h3", key: "panel" }],
  ["circle", { cx: "12", cy: "13", r: "5", key: "drum" }],
  ["path", { d: "M10.5 11c.7.7.7 1.3 0 2s-.7 1.3 0 2", key: "heat-1" }],
  ["path", { d: "M13.5 11c.7.7.7 1.3 0 2s-.7 1.3 0 2", key: "heat-2" }],
]);

// Lucide's refrigerator, with a snowflake on its lower door.
export const Freezer = createLucideIcon("freezer", [
  [
    "path",
    {
      d: "M5 6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6Z",
      key: "body",
    },
  ],
  ["path", { d: "M5 10h14", key: "doors" }],
  ["path", { d: "M12 13v6", key: "flake-1" }],
  ["path", { d: "m9.5 14.5 5 3", key: "flake-2" }],
  ["path", { d: "m14.5 14.5-5 3", key: "flake-3" }],
]);

/**
 * Each type's icon, as Settings and the add devices pages draw a device, and
 * a switch's tile an appliance.
 */
export const deviceTypeIcons: Record<DeviceType, LucideIcon> = {
  light: Lightbulb,
  thermostat: Flame,
  plug: Plug,
  switch: Power,
  "air-purifier": AirVent,
  "coffee-machine": Coffee,
  dehumidifier: Dehumidifier,
  fan: Fan,
  heater: Heater,
  dishwasher: Dishwasher,
  dryer: Dryer,
  "washing-machine": WashingMachine,
  freezer: Freezer,
  fridge: Refrigerator,
  router: Router,
  "other-appliance": PlugZap,
  "other-stays-on": PlugZap,
  button: CircleDot,
  motion: Footprints,
  contact: ContactClosed,
  door: DoorClosed,
  window: WindowClosed,
  "smart-speaker": Speaker,
  "media-player": TvMinimalPlay,
  tv: Tv,
  speaker: Speaker,
  sensor: Thermometer,
  unknown: Radio,
};

/**
 * A type's icon, and the general one for a type this version has none for,
 * as a newer core may serve.
 */
export function deviceTypeIcon(type: string | null | undefined): LucideIcon {
  return type && Object.hasOwn(deviceTypeIcons, type)
    ? deviceTypeIcons[type as DeviceType]
    : Radio;
}
