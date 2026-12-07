import {
  thermostatModes,
  type Localized,
  type PiecePreset,
} from "@meetsanctum/app-sdk";

import { inEachLanguage } from "./piece-words.js";

// The presets of the core's device pieces (core-pieces.ts), each a
// ready-made use of the device trigger, condition or step that Automations'
// Add lists for the devices that take it: a light turning on, a door
// opening, a player starting, a thermostat starting to heat or switching
// to cool. Automations offers a thermostat only those its features allow:
// heating's to one that heats, cooling's to one that cools, and each mode
// to one that has it.

type Presets = readonly PiecePreset<Localized>[];

// Heating's pieces show a flame and cooling's a snowflake; the rest of a
// thermostat's, its own icon.
const modeIcon = (mode: string) =>
  mode === "heat"
    ? ({ icon: "flame" } as const)
    : mode === "cool"
      ? ({ icon: "snowflake" } as const)
      : {};

/** What the device trigger watches for. */
export const deviceTriggerPresets = [
  {
    title: inEachLanguage((words) => words.trigger.device.turnsOn),
    sentence: inEachLanguage((words) => words.trigger.device.turnsOnSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.turnsOn),
    },
    config: { field: "on", operator: "is_on" },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.turnsOff),
    sentence: inEachLanguage((words) => words.trigger.device.turnsOffSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.turnsOff),
    },
    config: { field: "on", operator: "is_off" },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.brightness),
    sentence: inEachLanguage(
      (words) => words.trigger.device.brightnessSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.brightness),
    },
    config: { kind: "light", field: "brightness" },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.motion),
    sentence: inEachLanguage((words) => words.trigger.device.motionSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.motion),
    },
    config: { kind: "motion", field: "motion", operator: "is_on" },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.motionStops),
    sentence: inEachLanguage(
      (words) => words.trigger.device.motionStopsSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.motionStops),
    },
    config: {
      kind: "motion",
      field: "motion",
      operator: "is_off",
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.opens),
    sentence: inEachLanguage((words) => words.trigger.device.opensSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.opens),
    },
    config: {
      kind: "contact",
      field: "open",
      operator: "is_on",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.closes),
    sentence: inEachLanguage((words) => words.trigger.device.closesSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.closes),
    },
    config: {
      kind: "contact",
      field: "open",
      operator: "is_off",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.startsPlaying),
    sentence: inEachLanguage(
      (words) => words.trigger.device.startsPlayingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.startsPlaying),
    },
    config: {
      kind: "media",
      field: "activity",
      operator: "equals",
      value: "playing",
      fromKnown: true,
      loadingIsPlaying: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.pauses),
    sentence: inEachLanguage((words) => words.trigger.device.pausesSentence),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.pauses),
    },
    config: {
      kind: "media",
      field: "activity",
      operator: "equals",
      value: "paused",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.stopsPlaying),
    sentence: inEachLanguage(
      (words) => words.trigger.device.stopsPlayingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.stopsPlaying),
    },
    config: {
      kind: "media",
      field: "activity",
      operator: "equals",
      value: "idle",
      fromKnown: true,
      forSeconds: 5,
    },
  },
  // A thermostat's heating, from a state it knew: one found heating has
  // not just started.
  {
    title: inEachLanguage((words) => words.trigger.device.startsHeating),
    icon: "flame",
    sentence: inEachLanguage(
      (words) => words.trigger.device.startsHeatingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.startsHeating),
    },
    config: {
      kind: "thermostat",
      field: "action",
      operator: "equals",
      value: "heating",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.stopsHeating),
    icon: "flame",
    sentence: inEachLanguage(
      (words) => words.trigger.device.stopsHeatingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.stopsHeating),
    },
    config: {
      kind: "thermostat",
      field: "action",
      operator: "not_equals",
      value: "heating",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.startsCooling),
    icon: "snowflake",
    sentence: inEachLanguage(
      (words) => words.trigger.device.startsCoolingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.startsCooling),
    },
    config: {
      kind: "thermostat",
      field: "action",
      operator: "equals",
      value: "cooling",
      fromKnown: true,
    },
  },
  {
    title: inEachLanguage((words) => words.trigger.device.stopsCooling),
    icon: "snowflake",
    sentence: inEachLanguage(
      (words) => words.trigger.device.stopsCoolingSentence,
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage((words) => words.trigger.device.stopsCooling),
    },
    config: {
      kind: "thermostat",
      field: "action",
      operator: "not_equals",
      value: "cooling",
      fromKnown: true,
    },
  },
  // A thermostat's mode, set on it or from Sanctum, from a mode it knew.
  ...thermostatModes.map((mode) => ({
    title: inEachLanguage((words) => words.trigger.device.switchesTo[mode]),
    ...modeIcon(mode),
    sentence: inEachLanguage(
      (words) => words.trigger.device.switchesToSentence[mode],
    ),
    card: {
      name: "{device}",
      specifics: inEachLanguage(
        (words) => words.trigger.device.switchesTo[mode],
      ),
    },
    config: {
      kind: "thermostat",
      field: "mode",
      operator: "equals",
      value: mode,
      fromKnown: true,
    } as const,
  })),
] as const satisfies Presets;

/** What the device condition checks. */
export const deviceConditionPresets = [
  {
    title: inEachLanguage((words) => words.condition.device.isOn),
    sentence: inEachLanguage((words) => words.condition.device.isOnSentence),
    config: { field: "on", operator: "is_on" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isOff),
    sentence: inEachLanguage((words) => words.condition.device.isOffSentence),
    config: { field: "on", operator: "is_off" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.seesMotion),
    sentence: inEachLanguage(
      (words) => words.condition.device.seesMotionSentence,
    ),
    config: { field: "motion", operator: "is_on" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isOpen),
    sentence: inEachLanguage((words) => words.condition.device.isOpenSentence),
    config: { field: "open", operator: "is_on" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isClosed),
    sentence: inEachLanguage(
      (words) => words.condition.device.isClosedSentence,
    ),
    config: { field: "open", operator: "is_off" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isPlaying),
    sentence: inEachLanguage(
      (words) => words.condition.device.isPlayingSentence,
    ),
    config: {
      field: "activity",
      operator: "equals",
      value: "playing",
      loadingIsPlaying: true,
    },
  },
  {
    title: inEachLanguage((words) => words.condition.device.notPlaying),
    sentence: inEachLanguage(
      (words) => words.condition.device.notPlayingSentence,
    ),
    config: {
      field: "activity",
      operator: "not_equals",
      value: "playing",
      loadingIsPlaying: true,
    },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isHeating),
    icon: "flame",
    sentence: inEachLanguage(
      (words) => words.condition.device.isHeatingSentence,
    ),
    config: { field: "action", operator: "equals", value: "heating" },
  },
  {
    title: inEachLanguage((words) => words.condition.device.isCooling),
    icon: "snowflake",
    sentence: inEachLanguage(
      (words) => words.condition.device.isCoolingSentence,
    ),
    config: { field: "action", operator: "equals", value: "cooling" },
  },
  // Holding its target, or the range it keeps, neither heating nor cooling.
  {
    title: inEachLanguage((words) => words.condition.device.isIdle),
    sentence: inEachLanguage((words) => words.condition.device.isIdleSentence),
    config: { field: "action", operator: "equals", value: "idle" },
  },
  // A thermostat's off is its mode: it has no on.
  {
    title: inEachLanguage((words) => words.condition.device.isOff),
    sentence: inEachLanguage((words) => words.condition.device.isOffSentence),
    config: { field: "mode", operator: "equals", value: "off" },
  },
  ...(["heat", "cool", "auto"] as const).map((mode) => ({
    title: inEachLanguage((words) => words.condition.device.inMode[mode]),
    ...modeIcon(mode),
    sentence: inEachLanguage(
      (words) => words.condition.device.inModeSentence[mode],
    ),
    config: { field: "mode", operator: "equals", value: mode } as const,
  })),
] as const satisfies Presets;

/** What the device step sends. */
export const deviceStepPresets = [
  {
    title: inEachLanguage((words) => words.step.device.turnOn),
    sentence: inEachLanguage((words) => words.step.device.turnOnSentence),
    config: { command: { on: true } },
  },
  {
    title: inEachLanguage((words) => words.step.device.turnOff),
    sentence: inEachLanguage((words) => words.step.device.turnOffSentence),
    config: { command: { on: false } },
  },
  // Resume carries on with what a player had; it starts nothing new.
  {
    title: inEachLanguage((words) => words.step.device.resume),
    sentence: inEachLanguage((words) => words.step.device.resumeSentence),
    config: { command: { activity: "playing" }, resumeOnly: true },
  },
  {
    title: inEachLanguage((words) => words.step.device.pause),
    sentence: inEachLanguage((words) => words.step.device.pauseSentence),
    config: { command: { activity: "paused" } },
  },
  {
    title: inEachLanguage((words) => words.step.device.stop),
    sentence: inEachLanguage((words) => words.step.device.stopSentence),
    config: { command: { playback: "stop" } },
  },
  {
    title: inEachLanguage((words) => words.step.device.mute),
    sentence: inEachLanguage((words) => words.step.device.muteSentence),
    deviceKind: "media",
    config: { command: { muted: true } },
  },
  {
    title: inEachLanguage((words) => words.step.device.unmute),
    sentence: inEachLanguage((words) => words.step.device.unmuteSentence),
    deviceKind: "media",
    config: { command: { muted: false } },
  },
  // A thermostat's mode, at the targets it holds; a target is a
  // temperature step's (core-pieces.ts), and auto's is the range step's.
  {
    title: inEachLanguage((words) => words.step.device.heatingOn),
    icon: "flame",
    sentence: inEachLanguage((words) => words.step.device.heatingOnSentence),
    deviceKind: "thermostat",
    config: { command: { mode: "heat" } },
  },
  {
    title: inEachLanguage((words) => words.step.device.coolingOn),
    icon: "snowflake",
    sentence: inEachLanguage((words) => words.step.device.coolingOnSentence),
    deviceKind: "thermostat",
    config: { command: { mode: "cool" } },
  },
  {
    title: inEachLanguage((words) => words.step.device.turnOff),
    sentence: inEachLanguage((words) => words.step.device.turnOffSentence),
    deviceKind: "thermostat",
    config: { command: { mode: "off" } },
  },
] as const satisfies Presets;
