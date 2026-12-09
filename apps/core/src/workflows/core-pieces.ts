import {
  buttonAction,
  capabilityKinds,
  choice,
  fieldTitle,
  luxField,
  percentField,
  sunOffset,
  temperatureField,
  timeOfDay,
  type Localized,
  type PieceKind,
  type PieceWords,
  type SunEvent,
  type WorkflowRefinementCode,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import {
  capability,
  days,
  device,
  entities,
  field,
  forMinutes,
  lightsAre,
  lightsChange,
  lightsLocation,
  loadingIsPlaying,
  machine,
  motionLocation,
  operator,
  titleOf,
  value,
} from "./piece-fields.js";
import {
  deviceConditionPresets,
  deviceStepPresets,
  deviceTriggerPresets,
} from "./device-presets.js";
import { inEachLanguage } from "./piece-words.js";

// The core's own workflow pieces, for time, the sun, devices, remotes'
// presses, machines' programmes, the lights of a place, motion and the
// light level in a place (devices/motion.ts) and entities, beside those
// apps provide (pieces.ts).
// Media players' pieces read a player loading as playing (media.ts).
// Each carries the words Automations reads it with, as apps' pieces do
// (PieceWords), and a trigger the group its workflows are listed under. The
// client knows no piece by its id, so the words, the presets and the markers
// on each field are all it has.

// An app goes with a key, so a piece names the app behind a type only when
// the household picks one entity.
const oneEntity = (config: { app?: string; key?: string }) =>
  (config.app === undefined) === (config.key === undefined);
// Each rule of the core's own carries its code, which a problem goes by.
const pairing = {
  message: "an app and a key go together",
  params: { code: "app_and_key" satisfies WorkflowRefinementCode },
};

/** One of the core's own pieces. */
export type CorePiece = {
  title: Localized;
  config: z.ZodType;
  words?: PieceWords<Localized>;
  // A trigger's group (PieceInfo.group); none where the list groups its
  // workflows itself, as a device's by its category.
  group?: string;
};

export const corePieces = {
  trigger: {
    manual: {
      title: inEachLanguage((words) => words.trigger.manual.title),
      config: z.strictObject({}),
      group: "By hand",
      words: {
        sentence: inEachLanguage((words) => words.trigger.manual.sentence),
        card: { name: inEachLanguage((words) => words.trigger.manual.card) },
        icon: "hand",
      },
    },
    time: {
      title: inEachLanguage((words) => words.trigger.time.title),
      config: z.strictObject({ time: timeOfDay.meta(titleOf("time")), days }),
      group: "Time",
      words: {
        sentence: inEachLanguage((words) => words.trigger.time.sentence),
        card: { name: "{time}", specifics: "{days}" },
        icon: "clock",
      },
    },
    sun: {
      title: inEachLanguage((words) => words.trigger.sun.title),
      config: z.strictObject({
        event: choice({
          sunrise: inEachLanguage((words) => words.trigger.sun.sunrise),
          sunset: inEachLanguage((words) => words.trigger.sun.sunset),
        }).meta(titleOf("event")) satisfies z.ZodType<SunEvent>,
        offsetMinutes: sunOffset.meta(titleOf("offsetMinutes")),
      }),
      group: "Sunrise and sunset",
      words: {
        sentence: inEachLanguage((words) => words.trigger.sun.sentence),
        card: { name: "{event}", specifics: "{offsetMinutes}" },
        icon: "sunset",
        presets: [
          {
            title: inEachLanguage((words) => words.trigger.sun.atSunrise),
            sentence: inEachLanguage(
              (words) => words.trigger.sun.atSunriseSentence,
            ),
            icon: "sunrise",
            config: { event: "sunrise" },
          },
          {
            title: inEachLanguage((words) => words.trigger.sun.atSunset),
            sentence: inEachLanguage(
              (words) => words.trigger.sun.atSunsetSentence,
            ),
            icon: "sunset",
            config: { event: "sunset" },
          },
        ],
      },
    },
    device: {
      title: inEachLanguage((words) => words.trigger.device.title),
      config: z
        .strictObject({
          device: device.optional(),
          capability: capability.optional(),
          kind: z.enum(capabilityKinds).optional().meta(titleOf("kind")),
          field: field.optional(),
          operator: operator.optional(),
          value,
          loadingIsPlaying,
          // Fires only on a change from a value the core knew, not on a
          // device's first state: a door found open has not just opened.
          fromKnown: z
            .boolean()
            .optional()
            .meta(
              fieldTitle(
                inEachLanguage((words) => words.trigger.device.fromKnown),
              ),
            ),
          // Fires once the change has held this long, and not at all if it
          // is undone before: a player stopped for a moment between two
          // episodes has not stopped playing.
          forSeconds: z
            .number()
            .int()
            .min(1)
            .max(3600)
            .optional()
            .meta(
              fieldTitle(
                inEachLanguage((words) => words.trigger.device.forSeconds),
              ),
            ),
        })
        .refine(
          ({ forSeconds, field }) =>
            forSeconds === undefined || field !== undefined,
          {
            path: ["forSeconds"],
            message: "A hold needs a state field",
            params: {
              code: "hold_needs_state" satisfies WorkflowRefinementCode,
            },
          },
        ),
      words: {
        sentence: inEachLanguage((words) => words.trigger.device.sentence),
        card: {
          name: "{device}",
          specifics: inEachLanguage((words) => words.trigger.device.changes),
        },
        presets: deviceTriggerPresets,
      },
    },
    motion: {
      title: inEachLanguage((words) => words.trigger.motion.title),
      config: z.strictObject({ place: motionLocation }),
      group: "Motion",
      words: {
        sentence: inEachLanguage((words) => words.trigger.motion.sentence),
        card: {
          name: "{place}",
          specifics: inEachLanguage((words) => words.trigger.motion.card),
        },
        icon: "footprints",
      },
    },
    noMotion: {
      title: inEachLanguage((words) => words.trigger.noMotion.title),
      config: z.strictObject({ place: motionLocation, forMinutes }),
      group: "Motion",
      words: {
        sentence: inEachLanguage((words) => words.trigger.noMotion.sentence),
        card: {
          name: "{place}",
          specifics: inEachLanguage((words) => words.trigger.noMotion.card),
        },
        icon: "footprints",
        // Add starts it at 10 minutes, as Moods does.
        presets: [
          {
            title: inEachLanguage((words) => words.trigger.noMotion.preset),
            config: { forMinutes: 10 },
          },
        ],
      },
    },
    press: {
      title: inEachLanguage((words) => words.trigger.press.title),
      config: z.strictObject({
        device,
        capability: capability.optional(),
        // Any of its actions when left out.
        action: buttonAction.optional().meta(titleOf("press")),
      }),
      group: "Buttons",
      words: {
        sentence: inEachLanguage((words) => words.trigger.press.sentence),
        card: { name: "{device}", specifics: "{action}" },
        icon: "circle-dot",
      },
    },
    // A machine starting or finishing a programme, as the core tells it
    // from its plug's power (devices/cycles.ts): not on its first state,
    // so one found running at start has not just started.
    cycle: {
      title: inEachLanguage((words) => words.trigger.cycle.title),
      config: z.strictObject({
        device: machine,
        event: choice({
          starts: inEachLanguage((words) => words.trigger.cycle.starts),
          finishes: inEachLanguage((words) => words.trigger.cycle.finishes),
        }).meta(titleOf("event")),
      }),
      words: {
        // Its words are its device and its event, in any language.
        sentence: "{device} {event}",
        card: { name: "{device}", specifics: "{event}" },
        presets: (["starts", "finishes"] as const).map((event) => ({
          title: inEachLanguage((words) => words.trigger.cycle.presets[event]),
          sentence: inEachLanguage(
            (words) => words.trigger.cycle.presetSentences[event],
          ),
          card: {
            name: "{device}",
            specifics: inEachLanguage(
              (words) => words.trigger.cycle.presets[event],
            ),
          },
          config: { event },
        })),
      },
    },
    entity: {
      title: inEachLanguage((words) => words.trigger.entity.title),
      config: z
        .strictObject({
          ...entities,
          field: field.optional(),
          operator: operator.optional(),
          value,
        })
        .refine(oneEntity, pairing),
    },
  },
  condition: {
    device: {
      title: inEachLanguage((words) => words.condition.device.title),
      config: z.strictObject({
        device,
        capability: capability.optional(),
        field,
        operator,
        value,
        loadingIsPlaying,
      }),
      words: {
        presets: deviceConditionPresets,
      },
    },
    motion: {
      title: inEachLanguage((words) => words.condition.motion.title),
      config: z.strictObject({ place: motionLocation }),
      words: {
        sentence: inEachLanguage((words) => words.condition.motion.sentence),
        icon: "footprints",
      },
    },
    noMotion: {
      title: inEachLanguage((words) => words.condition.noMotion.title),
      config: z.strictObject({ place: motionLocation, forMinutes }),
      words: {
        sentence: inEachLanguage((words) => words.condition.noMotion.sentence),
        icon: "footprints",
        presets: [
          {
            title: inEachLanguage((words) => words.condition.noMotion.preset),
            config: { forMinutes: 10 },
          },
        ],
      },
    },
    lightLevel: {
      title: inEachLanguage((words) => words.condition.lightLevel.title),
      config: z.strictObject({
        place: motionLocation,
        is: choice({
          darker: inEachLanguage((words) => words.condition.lightLevel.darker),
          brighter: inEachLanguage(
            (words) => words.condition.lightLevel.brighter,
          ),
        }).meta(titleOf("is")),
        lux: luxField.meta(titleOf("lux")),
      }),
      words: {
        sentence: inEachLanguage(
          (words) => words.condition.lightLevel.sentence,
        ),
        icon: "sun",
        presets: [
          // Add starts each at a level a room is lit at, or dark under.
          {
            title: inEachLanguage(
              (words) => words.condition.lightLevel.darkerTitle,
            ),
            sentence: inEachLanguage(({ condition: { lightLevel } }) =>
              lightLevel.sentence.replace("{is}", lightLevel.darker),
            ),
            config: { is: "darker", lux: 30 },
          },
          {
            title: inEachLanguage(
              (words) => words.condition.lightLevel.brighterTitle,
            ),
            sentence: inEachLanguage(({ condition: { lightLevel } }) =>
              lightLevel.sentence.replace("{is}", lightLevel.brighter),
            ),
            config: { is: "brighter", lux: 100 },
          },
        ],
      },
    },
    entity: {
      title: inEachLanguage((words) => words.condition.entity.title),
      config: z
        .strictObject({
          ...entities,
          field,
          operator,
          value,
        })
        .refine(oneEntity, pairing)
        .refine(
          (config) => config.type !== undefined || config.key !== undefined,
          {
            message: "name an entity or a type",
            params: { code: "entity_or_type" satisfies WorkflowRefinementCode },
          },
        ),
    },
    time: {
      title: inEachLanguage((words) => words.condition.time.title),
      config: z
        .strictObject({
          after: timeOfDay.meta(titleOf("after")),
          before: timeOfDay.meta(titleOf("before")),
          days,
        })
        .refine((span) => span.after !== span.before, {
          message: "the times must differ",
          params: {
            code: "times_must_differ" satisfies WorkflowRefinementCode,
          },
        }),
      words: {
        sentence: inEachLanguage((words) => words.condition.time.sentence),
        icon: "clock",
      },
    },
    lights: {
      title: inEachLanguage((words) => words.condition.lights.title),
      config: z.strictObject({ place: lightsLocation, are: lightsAre }),
      words: {
        sentence: inEachLanguage((words) => words.condition.lights.sentence),
        icon: "lightbulb",
        presets: [
          {
            title: inEachLanguage((words) => words.condition.lights.anyOnTitle),
            sentence: inEachLanguage(
              (words) => words.condition.lights.anyOnSentence,
            ),
            config: { are: "anyOn" },
          },
          {
            title: inEachLanguage(
              (words) => words.condition.lights.allOffTitle,
            ),
            sentence: inEachLanguage(
              (words) => words.condition.lights.allOffSentence,
            ),
            config: { are: "allOff" },
          },
        ],
      },
    },
  },
  step: {
    device: {
      title: inEachLanguage((words) => words.step.device.title),
      config: z.strictObject({
        device,
        capability,
        command: z.record(z.string(), z.unknown()).meta(titleOf("command")),
        resumeOnly: z.literal(true).optional().meta({ hidden: true }),
      }),
      words: {
        presets: deviceStepPresets,
      },
    },
    volume: {
      title: inEachLanguage((words) => words.step.volume.title),
      config: z.strictObject({
        device: device.meta({ sends: { volume: 0 } }),
        capability,
        volume: percentField.meta({
          percent: true,
          ...fieldTitle(inEachLanguage((words) => words.step.volume.volume)),
        }),
      }),
      words: {
        sentence: inEachLanguage((words) => words.step.volume.sentence),
        // Add starts it at a level a room can talk over.
        presets: [
          {
            title: inEachLanguage((words) => words.step.volume.preset),
            config: { volume: 30 },
          },
        ],
      },
    },
    // Heats to a target: turns a thermostat that is off on, as setting a
    // temperature for the morning means.
    temperature: {
      title: inEachLanguage((words) => words.step.temperature.title),
      config: z.strictObject({
        // Its sends are by config field: the target goes as heatTarget.
        device: device.meta({ sends: { mode: "heat", target: 20 } }),
        capability,
        target: temperatureField.meta(
          fieldTitle(inEachLanguage((words) => words.step.temperature.target)),
        ),
      }),
      words: {
        sentence: inEachLanguage((words) => words.step.temperature.sentence),
        icon: "flame",
        // Add starts it at a temperature a room is comfortable at.
        presets: [
          {
            title: inEachLanguage((words) => words.step.temperature.preset),
            config: { target: 20 },
          },
        ],
      },
    },
    // Cools to a target: turns a thermostat that cools on in cool.
    coolTemperature: {
      title: inEachLanguage((words) => words.step.coolTemperature.title),
      config: z.strictObject({
        device: device.meta({ sends: { mode: "cool", coolTarget: 24 } }),
        capability,
        coolTarget: temperatureField.meta(
          fieldTitle(
            inEachLanguage((words) => words.step.coolTemperature.coolTarget),
          ),
        ),
      }),
      words: {
        sentence: inEachLanguage(
          (words) => words.step.coolTemperature.sentence,
        ),
        icon: "snowflake",
        // Add starts it at a temperature a room is comfortable at in summer.
        presets: [
          {
            title: inEachLanguage((words) => words.step.coolTemperature.preset),
            config: { coolTarget: 24 },
          },
        ],
      },
    },
    // Keeps a range: turns a thermostat that has auto on in auto, heating
    // below the one and cooling above the other, at least its gap apart.
    temperatureRange: {
      title: inEachLanguage((words) => words.step.temperatureRange.title),
      config: z.strictObject({
        device: device.meta({
          sends: { mode: "auto", heatTarget: 20, coolTarget: 24 },
        }),
        capability,
        heatTarget: temperatureField.meta(
          fieldTitle(
            inEachLanguage((words) => words.step.temperatureRange.heatTarget),
          ),
        ),
        coolTarget: temperatureField.meta(
          fieldTitle(
            inEachLanguage((words) => words.step.temperatureRange.coolTarget),
          ),
        ),
      }),
      words: {
        sentence: inEachLanguage(
          (words) => words.step.temperatureRange.sentence,
        ),
        presets: [
          {
            title: inEachLanguage(
              (words) => words.step.temperatureRange.preset,
            ),
            config: { heatTarget: 20, coolTarget: 24 },
          },
        ],
      },
    },
    lights: {
      title: inEachLanguage((words) => words.step.lights.title),
      config: z.strictObject({ place: lightsLocation, to: lightsChange }),
      words: {
        sentence: inEachLanguage((words) => words.step.lights.sentence),
        icon: "lightbulb",
        presets: [
          {
            title: inEachLanguage((words) => words.step.lights.onTitle),
            sentence: inEachLanguage((words) => words.step.lights.onSentence),
            config: { to: "on" },
          },
          {
            title: inEachLanguage((words) => words.step.lights.offTitle),
            sentence: inEachLanguage((words) => words.step.lights.offSentence),
            config: { to: "off" },
          },
          {
            title: inEachLanguage((words) => words.step.lights.toggleTitle),
            sentence: inEachLanguage(
              (words) => words.step.lights.toggleSentence,
            ),
            config: { to: "toggle" },
          },
        ],
      },
    },
  },
} as const satisfies Record<PieceKind, Record<string, CorePiece>>;

/**
 * What a core step about one device sends it, the device step's command,
 * the volume step's level or a temperature step's mode with its target or
 * targets, or undefined for another piece.
 */
export function deviceCommandOf(
  piece: string,
  config: unknown,
): DeviceStepConfig | undefined {
  if (piece === "device") {
    return config as DeviceStepConfig;
  }
  if (piece === "volume") {
    const { device, capability, volume } = config as VolumeStepConfig;
    return { device, capability, command: { volume } };
  }
  if (piece === "temperature") {
    const { device, capability, target } = config as TemperatureStepConfig;
    return {
      device,
      capability,
      command: { mode: "heat", heatTarget: target },
    };
  }
  if (piece === "coolTemperature") {
    const { device, capability, coolTarget } =
      config as CoolTemperatureStepConfig;
    return { device, capability, command: { mode: "cool", coolTarget } };
  }
  if (piece === "temperatureRange") {
    const { device, capability, heatTarget, coolTarget } =
      config as TemperatureRangeStepConfig;
    return {
      device,
      capability,
      command: { mode: "auto", heatTarget, coolTarget },
    };
  }
  return undefined;
}

export type DeviceTriggerConfig = z.output<
  typeof corePieces.trigger.device.config
>;
export type PressTriggerConfig = z.output<
  typeof corePieces.trigger.press.config
>;
export type CycleTriggerConfig = z.output<
  typeof corePieces.trigger.cycle.config
>;
export type DeviceConditionConfig = z.output<
  typeof corePieces.condition.device.config
>;
export type EntityTriggerConfig = z.output<
  typeof corePieces.trigger.entity.config
>;
export type EntityConditionConfig = z.output<
  typeof corePieces.condition.entity.config
>;
export type TimeTriggerConfig = z.output<typeof corePieces.trigger.time.config>;
export type SunTriggerConfig = z.output<typeof corePieces.trigger.sun.config>;
export type TimeConditionConfig = z.output<
  typeof corePieces.condition.time.config
>;
export type DeviceStepConfig = z.output<typeof corePieces.step.device.config>;
export type VolumeStepConfig = z.output<typeof corePieces.step.volume.config>;
export type TemperatureStepConfig = z.output<
  typeof corePieces.step.temperature.config
>;
export type CoolTemperatureStepConfig = z.output<
  typeof corePieces.step.coolTemperature.config
>;
export type TemperatureRangeStepConfig = z.output<
  typeof corePieces.step.temperatureRange.config
>;
export type LightsConditionConfig = z.output<
  typeof corePieces.condition.lights.config
>;
export type LightsStepConfig = z.output<typeof corePieces.step.lights.config>;
export type MotionTriggerConfig = z.output<
  typeof corePieces.trigger.motion.config
>;
export type NoMotionTriggerConfig = z.output<
  typeof corePieces.trigger.noMotion.config
>;
export type MotionConditionConfig = z.output<
  typeof corePieces.condition.motion.config
>;
export type NoMotionConditionConfig = z.output<
  typeof corePieces.condition.noMotion.config
>;
export type LightLevelConditionConfig = z.output<
  typeof corePieces.condition.lightLevel.config
>;
