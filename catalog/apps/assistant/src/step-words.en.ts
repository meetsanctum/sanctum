import type { LightColourName } from "@meetsanctum/app-sdk";

// What the chat lists for each thing the Assistant did, in English: short
// lines that start with what it did ("Turned off the Kitchen lights"), and
// each device's state in a word or two ("30 percent, warm white"). The
// home's names keep their spelling.

export const en = {
  /** A place's lights, as a step names them. */
  lights: {
    room: (room: string) => `the ${room} lights`,
    floor: (floor: string) => `the lights on ${floor}`,
    home: "all the lights",
    /** Lights chosen one by one, too many to name. */
    some: (count: number) => `${count} lights`,
  },
  turnedOn: (what: string) => `Turned on ${what}`,
  turnedOff: (what: string) => `Turned off ${what}`,
  brightened: (what: string) => `Brightened ${what}`,
  dimmed: (what: string) => `Dimmed ${what}`,
  setTo: (what: string, to: string) => `Set ${what} to ${to}`,
  changed: (what: string) => `Changed ${what}`,
  /** Something it looked at, or asked to change that already was. */
  checked: (what: string) => `Checked ${what}`,
  startedMood: (mood: string) => `Started the ${mood} mood`,
  ran: (name: string) => `Ran ${name}`,
  ranInApp: "Ran something in an app",
  announced: "Made an announcement",
  history: (device: string) => `Looked back at ${device}`,
  activity: (device: string) => `Checked what happened at ${device}`,
  homeActivity: "Checked what happened at home",
  checkedApp: (app: string) => `Checked ${app}`,
  checkedApps: "Checked what apps bring",
  usedApp: "Used an app",

  /** A device's state. */
  on: "on",
  off: "off",
  percent: (percent: string) => `${percent} percent`,
  whites: { warm: "warm white", neutral: "white", cool: "cool white" },
  colours: {
    Red: "red",
    Orange: "orange",
    Yellow: "yellow",
    Lime: "lime",
    Green: "green",
    Cyan: "cyan",
    Blue: "blue",
    Magenta: "magenta",
  } satisfies Record<LightColourName, string>,
  /** A thermostat's mode, as "Set Office Heat Pump to cool" says it. */
  modes: { heat: "heat", cool: "cool", auto: "auto" },
  /** A device that didn't do what was asked. */
  didntAnswer: "didn't answer",
  notChanged: "couldn't be changed",
};
