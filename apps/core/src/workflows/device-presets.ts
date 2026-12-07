import type { Localized, PiecePreset } from "@meetsanctum/app-sdk";

import { inEachLanguage } from "./piece-words.js";

// The presets of the core's device pieces (core-pieces.ts), each a
// ready-made use of the device trigger, condition or step that Automations'
// Add lists for the devices that take it: a light turning on, a door
// opening, a player starting, a thermostat starting to heat.

type Presets = readonly PiecePreset<Localized>[];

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
    sentence: inEachLanguage(
      (words) => words.condition.device.isHeatingSentence,
    ),
    config: { field: "action", operator: "equals", value: "heating" },
  },
  // A thermostat's off is its mode: it has no on.
  {
    title: inEachLanguage((words) => words.condition.device.heatingOff),
    sentence: inEachLanguage(
      (words) => words.condition.device.heatingOffSentence,
    ),
    config: { field: "mode", operator: "equals", value: "off" },
  },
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
  // A thermostat's heating, by its mode; its target is the temperature
  // step's (core-pieces.ts).
  {
    title: inEachLanguage((words) => words.step.device.heatingOn),
    sentence: inEachLanguage((words) => words.step.device.heatingOnSentence),
    deviceKind: "thermostat",
    config: { command: { mode: "heat" } },
  },
  {
    title: inEachLanguage((words) => words.step.device.heatingOff),
    sentence: inEachLanguage((words) => words.step.device.heatingOffSentence),
    deviceKind: "thermostat",
    config: { command: { mode: "off" } },
  },
] as const satisfies Presets;
