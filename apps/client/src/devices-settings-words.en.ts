import { number, plural } from "@meetsanctum/app-sdk/words";

import type { DeviceGroup } from "./device-groups";

// What Settings → Devices says in English: its list of categories, a
// category's page with its devices, what a screen reader hears of what they
// do, and the devices found on the network to add. A name in them is a
// device's or a dashboard's, as the household has it, or an app's.

export const en = {
  devices: "Devices",
  addDevices: "Add devices",
  /** The group of the devices no category holds, as its row and page are titled. */
  unknownDevices: "Unknown Devices",
  noDevices: "No devices yet.",
  /** A category's page once its last device went, until someone goes back. */
  noneLeft: {
    lights: {
      title: "No lights any more",
      detail: "Lights you add show here",
    },
    switches: {
      title: "No switches any more",
      detail: "Switches you add show here",
    },
    environment: {
      title: "No sensors any more",
      detail: "Sensors you add show here",
    },
    security: {
      title: "No security devices any more",
      detail: "Contact and motion sensors you add show here",
    },
    media: {
      title: "No media players any more",
      detail: "Media players you add show here",
    },
    buttons: {
      title: "No buttons any more",
      detail: "Buttons you add show here",
    },
    unknown: {
      title: "No unknown devices any more",
      detail: "Unknown devices you add show here",
    },
  } satisfies Record<DeviceGroup, { title: string; detail: string }>,

  // What a category's row counts.
  needAttention: (count: number) =>
    plural("en", count, {
      one: "# needs attention",
      other: "# need attention",
    }),
  updates: (count: number) =>
    plural("en", count, { one: "# update", other: "# updates" }),
  /** Devices found on the network to add: "2 found". */
  found: (count: number) => `${number("en", count)} found`,
  deviceCount: (count: number) =>
    plural("en", count, { one: "# device", other: "# devices" }),

  // What a device's menu could not do, under its row.
  notMoved: (name: string) => `${name} wasn't moved`,
  /** A type it was to be shown as, by its title: "Desk wasn't shown as Light". */
  notShownAs: (name: string, type: string) => `${name} wasn't shown as ${type}`,
  notIncluded: (name: string) => `${name} wasn't included in room summaries`,
  notLeftOut: (name: string) => `${name} wasn't left out of room summaries`,
  /** A dashboard by its name: "Lamp wasn't added to Home". */
  notAddedTo: (name: string, dashboard: string) =>
    `${name} wasn't added to ${dashboard}`,
  notTakenOff: (name: string, dashboard: string) =>
    `${name} wasn't taken off ${dashboard}`,
  historyNotKept: (name: string) => `${name}'s history still isn't kept`,
  connectionNotChecked: (name: string) => `${name}'s connection wasn't checked`,

  // What a screen reader hears once a device's update, check or repair ends.
  updated: (name: string) => `${name} is updated.`,
  updateUnfinished: (name: string) => `${name}'s update didn't finish.`,
  updateAvailable: (name: string) => `An update is available for ${name}.`,
  upToDate: (name: string) => `${name} is up to date.`,
  didntAnswer: (name: string) => `${name} didn't answer.`,
  connected: (name: string) => `${name} is connected.`,
  updateStopped: (name: string) => `${name}'s update is stopped.`,
  repaired: (name: string) => `${name} is repaired.`,

  // A category's devices found on the network.
  foundOnNetwork: "Found on Your Network",
  add: "Add",
  /** Add for a screen reader, with what it is: "Add Kitchen, Hue bulb". */
  addFound: (name: string) => `Add ${name}`,
  addFoundDescribed: (name: string, description: string) =>
    `Add ${name}, ${description}`,
  notSupported: "Not supported",
};
