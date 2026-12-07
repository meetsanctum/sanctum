import type { DeviceType } from "@meetsanctum/app-sdk";
import {
  CircleDot,
  createLucideIcon,
  DoorClosed,
  Flame,
  Footprints,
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
} from "lucide-react";

import { ContactClosed, WindowClosed } from "@meetsanctum/ui-sdk";

import {
  MovingAirPurifier,
  MovingCoffeeMachine,
  MovingDehumidifier,
  MovingDishwasher,
  MovingDryer,
  MovingFan,
  MovingHeater,
  MovingOtherAppliance,
  MovingWashingMachine,
  type TypeIcon,
} from "./appliance-icons";

// What a device is, as an icon: its type's, wherever it shows, whether its
// driver says the type or the household shows a plug as it. An appliance
// that moves while on is drawn in its layers (appliance-icons.tsx), and
// still everywhere but on a tile that is on. Appliances Lucide has none
// for are drawn on its grid in its manner.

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
export const deviceTypeIcons: Record<DeviceType, TypeIcon> = {
  light: Lightbulb,
  thermostat: Flame,
  plug: Plug,
  switch: Power,
  "air-purifier": MovingAirPurifier,
  "coffee-machine": MovingCoffeeMachine,
  dehumidifier: MovingDehumidifier,
  fan: MovingFan,
  heater: MovingHeater,
  dishwasher: MovingDishwasher,
  dryer: MovingDryer,
  "washing-machine": MovingWashingMachine,
  freezer: Freezer,
  fridge: Refrigerator,
  router: Router,
  "other-appliance": MovingOtherAppliance,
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
export function deviceTypeIcon(type: string | null | undefined): TypeIcon {
  return type && Object.hasOwn(deviceTypeIcons, type)
    ? deviceTypeIcons[type as DeviceType]
    : Radio;
}
