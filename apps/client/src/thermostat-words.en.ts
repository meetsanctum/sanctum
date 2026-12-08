import { historyWords } from "./device-history-words";

// What thermostats say in English: on a thermostat's tile, at the start of
// a room's line, on its Thermostat page's dial, mode and power, under its
// temperature on Readings, and on Environment's card and in the home's
// status. Temperatures in them are already in the home's unit ("21°").

export const en = {
  /** While it heats: "Heating to 21°". */
  heatingTo: (target: string) => `Heating to ${target}`,
  /** While it is on without reporting heat: "Set to 21°". */
  setTo: (target: string) => `Set to ${target}`,
  /** While it cools: "Cooling to 24°". */
  coolingTo: (target: string) => `Cooling to ${target}`,
  /** In auto, while it neither heats nor cools: "Keeping 20 – 24°". */
  keeping: (range: string) => `Keeping ${range}`,
  off: "Off",
  /** A tile's line, the temperature it goes by first: "17.5° · Heating to 21°". */
  withTemperature: (temperature: string, doing: string) =>
    `${temperature} · ${doing}`,
  /** A room's temperature that opens its thermostat, for a screen reader: "Office Thermostat, 17.5°, Heating to 21°". */
  roomLineLabel: (name: string, temperature: string | null, doing: string) =>
    temperature === null
      ? `${name}, ${doing}`
      : `${name}, ${temperature}, ${doing}`,

  // Its Thermostat page.
  heating: "Heating",
  cooling: "Cooling",
  idle: "Idle",
  on: "On",
  offline: "Offline",
  /** Over a target being set, in the dial's middle. */
  newTarget: "Set to",
  target: "Target",
  /** What the dial says to a screen reader: "17.5° now, heating to 21°". */
  dialHeating: (now: string, target: string) =>
    `${now} now, heating to ${target}`,
  dialCooling: (now: string, target: string) =>
    `${now} now, cooling to ${target}`,
  dialIdle: (now: string, target: string) => `${now} now, set to ${target}`,
  dialKeeping: (now: string, range: string) => `${now} now, keeping ${range}`,
  dialOff: (now: string) => `${now} now, heating off`,
  /** Off, for one that cools too. */
  dialOffAll: (now: string) => `${now} now, off`,
  /** One that measures nothing: "Heating to 21°". */
  dialTargetOnly: (doing: string) => doing,
  /** One whose temperature is one it can't have: "Sensor error, heating to 21°". */
  dialErrorHeating: (target: string) => `Sensor error, heating to ${target}`,
  dialErrorCooling: (target: string) => `Sensor error, cooling to ${target}`,
  dialErrorIdle: (target: string) => `Sensor error, set to ${target}`,
  dialErrorKeeping: (range: string) => `Sensor error, keeping ${range}`,
  dialErrorOff: "Sensor error, heating off",
  dialErrorOffAll: "Sensor error, off",
  lower: (to: string) => `Lower the target to ${to}`,
  raise: (to: string) => `Raise the target to ${to}`,

  // In auto, its two targets: each a knob on the dial and a button under
  // the temperature, which chooses the one − and + move.
  heatBelow: "Heat below",
  coolAbove: "Cool above",
  /** A target's button: "Heat below 20°". */
  heatBelowTarget: (target: string) => `Heat below ${target}`,
  coolAboveTarget: (target: string) => `Cool above ${target}`,
  /** What a knob says to a screen reader: "22° now, heat below 20°". */
  dialHeatBelow: (now: string, target: string) =>
    `${now} now, heat below ${target}`,
  dialCoolAbove: (now: string, target: string) =>
    `${now} now, cool above ${target}`,
  lowerHeatBelow: (to: string) => `Lower heat below to ${to}`,
  raiseHeatBelow: (to: string) => `Raise heat below to ${to}`,
  lowerCoolAbove: (to: string) => `Lower cool above to ${to}`,
  raiseCoolAbove: (to: string) => `Raise cool above to ${to}`,
  /** Neither chosen, − and + move both: "Lower the range to 19.5 – 23.5°". */
  lowerRange: (to: string) => `Lower the range to ${to}`,
  raiseRange: (to: string) => `Raise the range to ${to}`,

  // Its mode, where it has more than off and heat.
  mode: "Mode",
  modes: { off: "Off", heat: "Heat", cool: "Cool", auto: "Auto" },
  didntSwitch: (name: string, mode: string) =>
    `${name} didn't switch to ${mode}.`,

  turnOn: (name: string) => `Turn on ${name}`,
  turnOff: (name: string) => `Turn off ${name}`,
  didntTurnOn: (name: string) => `${name} didn't turn on.`,
  didntTurnOff: (name: string) => `${name} didn't turn off.`,
  didntSet: (name: string, target: string) => `${name} didn't take ${target}.`,

  // Its heating and cooling over Readings' temperature.
  /** How long it heated over the last 24 hours: "Heated 5 h 45 min". */
  heated: (seconds: number) =>
    seconds > 0
      ? `Heated ${historyWords.en.durationAlone(seconds)}`
      : "Didn't heat",
  /** How long it cooled over the last 24 hours: "Cooled 4 h". */
  cooled: (seconds: number) =>
    seconds > 0
      ? `Cooled ${historyWords.en.durationAlone(seconds)}`
      : "Didn't cool",
  /** Each target's dash, where it has both. */
  heatingTarget: "Heating target",
  coolingTarget: "Cooling target",

  // Environment's card and the home's status.
  thermostats: "Thermostats",
  heatingCount: (count: number) => `${count} heating`,
  coolingCount: (count: number) => `${count} cooling`,
  offCount: (count: number) => `${count} off`,
  /** None heats, cools or is off. */
  notHeating: "Not heating",
  unknownHeating: "Heating status unknown",
  /** As unknownHeating, where one can cool. */
  unknownDoing: "Status unknown",
};
