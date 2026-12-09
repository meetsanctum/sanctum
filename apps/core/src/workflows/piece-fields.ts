import {
  choice,
  daysOfWeek,
  fieldTitle,
  minutesField,
  names,
  partOf,
  stateOperators,
  type LightsChange,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { lightsPlace } from "../devices/lights.js";
import { motionPlace } from "../devices/motion.js";
import { inEachLanguage, pieceWords } from "./piece-words.js";

export const titleOf = (key: keyof typeof pieceWords.en.field) =>
  fieldTitle(inEachLanguage((words) => words.field[key]));

export const field = z.string().min(1).max(100).meta(titleOf("field"));
export const operator = z.enum(stateOperators).meta(titleOf("operator"));
export const value = z.unknown().optional().meta(titleOf("value"));
export const device = names("device").meta(titleOf("device"));
// A device that runs a programme, a washing machine, a dryer or a
// dishwasher whose plug measures, which Automations' pickers list alone.
export const machine = device.meta({ machine: true });
export const capability = partOf("device").meta(titleOf("capability"));
export const motionLocation = motionPlace.meta(titleOf("place"));
export const lightsLocation = lightsPlace.meta(titleOf("place"));
export const forMinutes = minutesField.meta(titleOf("forMinutes"));
export const days = daysOfWeek.meta(titleOf("days"));
export const loadingIsPlaying = z
  .literal(true)
  .optional()
  .meta({ hidden: true });

// An entity piece names one entity by its app and key, or every one of a type.
const entityId = z.string().min(1).max(128);
export const entities = {
  type: entityId.optional().meta(titleOf("type")),
  app: entityId.optional().meta(titleOf("app")),
  key: entityId.optional().meta(titleOf("key")),
};

export const lightsChange = choice({
  toggle: inEachLanguage((words) => words.step.lights.toggle),
  on: inEachLanguage((words) => words.step.lights.on),
  off: inEachLanguage((words) => words.step.lights.off),
  brighter: inEachLanguage((words) => words.step.lights.brighter),
  dimmer: inEachLanguage((words) => words.step.lights.dimmer),
  brightenWhileHeld: inEachLanguage(
    (words) => words.step.lights.brightenWhileHeld,
  ),
  dimWhileHeld: inEachLanguage((words) => words.step.lights.dimWhileHeld),
  brightenOrDimWhileHeld: inEachLanguage(
    (words) => words.step.lights.brightenOrDimWhileHeld,
  ),
}).meta(titleOf("action")) satisfies z.ZodType<LightsChange>;

export const lightsAre = choice({
  anyOn: inEachLanguage((words) => words.condition.lights.anyOn),
  allOff: inEachLanguage((words) => words.condition.lights.allOff),
}).meta(titleOf("are"));
