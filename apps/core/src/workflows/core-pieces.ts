import {
  buttonAction,
  capabilityKinds,
  choice,
  fieldTitle,
  luxField,
  minutesField,
  names,
  partOf,
  percentField,
  stateOperators,
  type Localized,
  type PieceKind,
  type PieceWords,
  type WorkflowRefinementCode,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { lightsAre, lightsChange, lightsPlace } from "../devices/lights.js";
import { motionPlace } from "../devices/motion.js";
import { sunTrigger, timeCondition, timeTrigger } from "./schedule-pieces.js";

// The core's own workflow pieces, for time, the sun, devices, remotes'
// presses, the lights of a place, motion and the light level in a place
// (devices/motion.ts) and entities, beside those apps provide (pieces.ts).
// Media players' pieces read a player loading as playing (media.ts).
// Each carries the words Automations reads it with, as apps' pieces do
// (PieceWords), and a trigger the group its workflows are listed under. The
// client knows no piece by its id, so the words, the presets and the markers
// on each field are all it has.

const device = names("device").meta(fieldTitle({ en: "Device", de: "Gerät" }));
const capability = partOf("device").meta(
  fieldTitle({ en: "Capability", de: "Gerätefunktion" }),
);
const field = z
  .string()
  .min(1)
  .max(100)
  .meta(fieldTitle({ en: "Field", de: "Feld" }));
const operator = z
  .enum(stateOperators)
  .meta(fieldTitle({ en: "Operator", de: "Vergleich" }));
const value = z
  .unknown()
  .optional()
  .meta(fieldTitle({ en: "Value", de: "Wert" }));
const placeTitle = fieldTitle({ en: "Place", de: "Ort" });
const place = motionPlace.meta(placeTitle);
const lightPlace = lightsPlace.meta(placeTitle);
const forMinutes = minutesField.meta(
  fieldTitle({ en: "Minutes", de: "Minuten" }),
);
const entityId = z.string().min(1).max(128);
const loadingIsPlaying = z.literal(true).optional().meta({ hidden: true });

// Which entities an entity piece means: one, by its app and key, or every
// one of a type. An app goes with a key, so a piece names the app behind a
// type only when the household picks one entity.
const entities = {
  type: entityId.optional().meta(fieldTitle({ en: "Type", de: "Typ" })),
  app: entityId.optional().meta(fieldTitle({ en: "App", de: "App" })),
  key: entityId.optional().meta(fieldTitle({ en: "Key", de: "Schlüssel" })),
};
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
      title: { en: "Run by hand", de: "Von Hand starten" },
      config: z.strictObject({}),
      group: "By hand",
      words: {
        sentence: { en: "By hand", de: "Von Hand" },
        card: { name: { en: "By hand", de: "Von Hand" } },
        icon: "hand",
      },
    },
    time: timeTrigger,
    sun: sunTrigger,
    device: {
      title: { en: "A device changes", de: "Ein Gerät ändert sich" },
      config: z
        .strictObject({
          device: device.optional(),
          capability: capability.optional(),
          kind: z
            .enum(capabilityKinds)
            .optional()
            .meta(fieldTitle({ en: "Kind", de: "Art" })),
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
              fieldTitle({
                en: "Only on a change",
                de: "Nur bei einer Änderung",
              }),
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
              fieldTitle({ en: "Held for seconds", de: "Dauer in Sekunden" }),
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
        sentence: { en: "{device} changes", de: "{device} ändert sich" },
        card: {
          name: "{device}",
          specifics: { en: "Changes", de: "Ändert sich" },
        },
        presets: [
          {
            title: { en: "Turns on", de: "Schaltet sich ein" },
            sentence: {
              en: "{device} turns on",
              de: "{device} schaltet sich ein",
            },
            card: {
              name: "{device}",
              specifics: { en: "Turns on", de: "Schaltet sich ein" },
            },
            config: { field: "on", operator: "is_on" },
          },
          {
            title: { en: "Turns off", de: "Schaltet sich aus" },
            sentence: {
              en: "{device} turns off",
              de: "{device} schaltet sich aus",
            },
            card: {
              name: "{device}",
              specifics: { en: "Turns off", de: "Schaltet sich aus" },
            },
            config: { field: "on", operator: "is_off" },
          },
          {
            title: { en: "Brightness changes", de: "Helligkeit ändert sich" },
            sentence: {
              en: "{device}'s brightness changes",
              de: "Die Helligkeit von {device} ändert sich",
            },
            card: {
              name: "{device}",
              specifics: {
                en: "Brightness changes",
                de: "Helligkeit ändert sich",
              },
            },
            config: { kind: "light", field: "brightness" },
          },
          {
            title: { en: "Detects motion", de: "Erkennt Bewegung" },
            sentence: {
              en: "{device} detects motion",
              de: "{device} erkennt Bewegung",
            },
            card: {
              name: "{device}",
              specifics: { en: "Detects motion", de: "Erkennt Bewegung" },
            },
            config: { kind: "motion", field: "motion", operator: "is_on" },
          },
          {
            title: { en: "Motion stops", de: "Erkennt keine Bewegung mehr" },
            sentence: {
              en: "{device}'s motion stops",
              de: "{device} erkennt keine Bewegung mehr",
            },
            card: {
              name: "{device}",
              specifics: {
                en: "Motion stops",
                de: "Erkennt keine Bewegung mehr",
              },
            },
            config: {
              kind: "motion",
              field: "motion",
              operator: "is_off",
            },
          },
          {
            title: { en: "Opens", de: "Öffnet sich" },
            sentence: { en: "{device} opens", de: "{device} öffnet sich" },
            card: {
              name: "{device}",
              specifics: { en: "Opens", de: "Öffnet sich" },
            },
            config: {
              kind: "contact",
              field: "open",
              operator: "is_on",
              fromKnown: true,
            },
          },
          {
            title: { en: "Closes", de: "Schließt sich" },
            sentence: { en: "{device} closes", de: "{device} schließt sich" },
            card: {
              name: "{device}",
              specifics: { en: "Closes", de: "Schließt sich" },
            },
            config: {
              kind: "contact",
              field: "open",
              operator: "is_off",
              fromKnown: true,
            },
          },
          {
            title: { en: "Starts playing", de: "Startet die Wiedergabe" },
            sentence: {
              en: "{device} starts playing",
              de: "{device} startet die Wiedergabe",
            },
            card: {
              name: "{device}",
              specifics: { en: "Starts playing", de: "Startet die Wiedergabe" },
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
            title: { en: "Pauses", de: "Pausiert die Wiedergabe" },
            sentence: {
              en: "{device} pauses",
              de: "{device} pausiert die Wiedergabe",
            },
            card: {
              name: "{device}",
              specifics: { en: "Pauses", de: "Pausiert die Wiedergabe" },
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
            title: { en: "Stops playing", de: "Beendet die Wiedergabe" },
            sentence: {
              en: "{device} stops playing",
              de: "{device} beendet die Wiedergabe",
            },
            card: {
              name: "{device}",
              specifics: { en: "Stops playing", de: "Beendet die Wiedergabe" },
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
        ],
      },
    },
    motion: {
      title: { en: "Motion in a place", de: "Bewegung an einem Ort" },
      config: z.strictObject({ place }),
      group: "Motion",
      words: {
        sentence: { en: "Motion in {place}", de: "Bewegung in {place}" },
        card: { name: "{place}", specifics: { en: "Motion", de: "Bewegung" } },
        icon: "footprints",
      },
    },
    noMotion: {
      title: {
        en: "No motion in a place for a while",
        de: "Eine Weile keine Bewegung an einem Ort",
      },
      config: z.strictObject({ place, forMinutes }),
      group: "Motion",
      words: {
        sentence: {
          en: "No motion in {place} for {forMinutes}",
          de: "{forMinutes} lang keine Bewegung in {place}",
        },
        card: {
          name: "{place}",
          specifics: {
            en: "No motion for {forMinutes}",
            de: "{forMinutes} lang keine Bewegung",
          },
        },
        icon: "footprints",
        // Add starts it at 10 minutes, as Moods does.
        presets: [
          {
            title: {
              en: "No motion for a while",
              de: "Eine Weile keine Bewegung",
            },
            config: { forMinutes: 10 },
          },
        ],
      },
    },
    press: {
      title: { en: "A remote is pressed", de: "Ein Taster wird gedrückt" },
      config: z.strictObject({
        device,
        capability: capability.optional(),
        // Any of its actions when left out.
        action: buttonAction
          .optional()
          .meta(fieldTitle({ en: "Action", de: "Tastendruck" })),
      }),
      group: "Buttons",
      words: {
        sentence: { en: "{action} on {device}", de: "{action} an {device}" },
        card: { name: "{device}", specifics: "{action}" },
        icon: "circle-dot",
      },
    },
    entity: {
      title: { en: "An entity changes", de: "Eine Entität ändert sich" },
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
      title: { en: "A device is", de: "Ein Gerät hat einen Zustand" },
      config: z.strictObject({
        device,
        capability: capability.optional(),
        field,
        operator,
        value,
        loadingIsPlaying,
      }),
      words: {
        presets: [
          {
            title: { en: "Is on", de: "Ist eingeschaltet" },
            sentence: {
              en: "{device} is on",
              de: "{device} ist eingeschaltet",
            },
            config: { field: "on", operator: "is_on" },
          },
          {
            title: { en: "Is off", de: "Ist ausgeschaltet" },
            sentence: {
              en: "{device} is off",
              de: "{device} ist ausgeschaltet",
            },
            config: { field: "on", operator: "is_off" },
          },
          {
            title: { en: "Sees motion", de: "Erkennt Bewegung" },
            sentence: {
              en: "{device} sees motion",
              de: "{device} erkennt Bewegung",
            },
            config: { field: "motion", operator: "is_on" },
          },
          {
            title: { en: "Is open", de: "Ist offen" },
            sentence: { en: "{device} is open", de: "{device} ist offen" },
            config: { field: "open", operator: "is_on" },
          },
          {
            title: { en: "Is closed", de: "Ist geschlossen" },
            sentence: {
              en: "{device} is closed",
              de: "{device} ist geschlossen",
            },
            config: { field: "open", operator: "is_off" },
          },
          {
            title: { en: "Is playing", de: "Spielt gerade" },
            sentence: {
              en: "{device} is playing",
              de: "{device} spielt gerade",
            },
            config: {
              field: "activity",
              operator: "equals",
              value: "playing",
              loadingIsPlaying: true,
            },
          },
          {
            title: { en: "Isn't playing", de: "Spielt gerade nichts" },
            sentence: {
              en: "{device} isn't playing",
              de: "{device} spielt gerade nichts",
            },
            config: {
              field: "activity",
              operator: "not_equals",
              value: "playing",
              loadingIsPlaying: true,
            },
          },
        ],
      },
    },
    motion: {
      title: {
        en: "There's motion in a place",
        de: "Es gibt Bewegung an einem Ort",
      },
      config: z.strictObject({ place }),
      words: {
        sentence: {
          en: "There's motion in {place}",
          de: "Es gibt Bewegung in {place}",
        },
        icon: "footprints",
      },
    },
    noMotion: {
      title: {
        en: "No motion in a place for a while",
        de: "Eine Weile keine Bewegung an einem Ort",
      },
      config: z.strictObject({ place, forMinutes }),
      words: {
        sentence: {
          en: "No motion in {place} for {forMinutes}",
          de: "{forMinutes} lang keine Bewegung in {place}",
        },
        icon: "footprints",
        presets: [
          {
            title: {
              en: "No motion for a while",
              de: "Eine Weile keine Bewegung",
            },
            config: { forMinutes: 10 },
          },
        ],
      },
    },
    lightLevel: {
      title: { en: "A place's light level", de: "Helligkeit an einem Ort" },
      config: z.strictObject({
        place,
        is: choice({
          darker: { en: "darker than", de: "dunkler als" },
          brighter: { en: "brighter than", de: "heller als" },
        }).meta(fieldTitle({ en: "Is", de: "Vergleich" })),
        lux: luxField.meta(fieldTitle({ en: "Light level", de: "Helligkeit" })),
      }),
      words: {
        sentence: {
          en: "{place} is {is} {lux}",
          de: "In {place} ist es {is} {lux}",
        },
        icon: "sun",
        presets: [
          // Add starts each at a level a room is lit at, or dark under.
          {
            title: { en: "Darker than", de: "Dunkler als" },
            sentence: {
              en: "{place} is darker than {lux}",
              de: "In {place} ist es dunkler als {lux}",
            },
            config: { is: "darker", lux: 30 },
          },
          {
            title: { en: "Brighter than", de: "Heller als" },
            sentence: {
              en: "{place} is brighter than {lux}",
              de: "In {place} ist es heller als {lux}",
            },
            config: { is: "brighter", lux: 100 },
          },
        ],
      },
    },
    entity: {
      title: { en: "An entity is", de: "Eine Entität hat einen Zustand" },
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
    time: timeCondition,
    lights: {
      title: {
        en: "Lights are on or off",
        de: "Licht ist ein- oder ausgeschaltet",
      },
      config: z.strictObject({
        place: lightPlace,
        are: lightsAre.meta(fieldTitle({ en: "Are", de: "Zustand" })),
      }),
      words: {
        sentence: { en: "In {place}, {are}", de: "In {place} {are}" },
        icon: "lightbulb",
        presets: [
          {
            title: { en: "Any light is on", de: "Mindestens ein Licht ist an" },
            sentence: {
              en: "In {place}, any light is on",
              de: "In {place} ist mindestens ein Licht an",
            },
            config: { are: "anyOn" },
          },
          {
            title: { en: "Every light is off", de: "Alle Lichter sind aus" },
            sentence: {
              en: "In {place}, every light is off",
              de: "In {place} sind alle Lichter aus",
            },
            config: { are: "allOff" },
          },
        ],
      },
    },
  },
  step: {
    device: {
      title: { en: "Command a device", de: "Ein Gerät steuern" },
      config: z.strictObject({
        device,
        capability,
        command: z
          .record(z.string(), z.unknown())
          .meta(fieldTitle({ en: "Command", de: "Befehl" })),
        resumeOnly: z.literal(true).optional().meta({ hidden: true }),
      }),
      words: {
        presets: [
          {
            title: { en: "Turn on", de: "Einschalten" },
            sentence: { en: "Turn on {device}", de: "{device} einschalten" },
            config: { command: { on: true } },
          },
          {
            title: { en: "Turn off", de: "Ausschalten" },
            sentence: { en: "Turn off {device}", de: "{device} ausschalten" },
            config: { command: { on: false } },
          },
          // Resume carries on with what a player had; it starts nothing new.
          {
            title: { en: "Resume", de: "Fortsetzen" },
            sentence: {
              en: "Resume {device}",
              de: "Wiedergabe auf {device} fortsetzen",
            },
            config: { command: { activity: "playing" }, resumeOnly: true },
          },
          {
            title: { en: "Pause", de: "Pausieren" },
            sentence: {
              en: "Pause {device}",
              de: "Wiedergabe auf {device} pausieren",
            },
            config: { command: { activity: "paused" } },
          },
          {
            title: { en: "Stop", de: "Stoppen" },
            sentence: {
              en: "Stop {device}",
              de: "Wiedergabe auf {device} stoppen",
            },
            config: { command: { playback: "stop" } },
          },
          {
            title: { en: "Mute", de: "Stummschalten" },
            sentence: { en: "Mute {device}", de: "{device} stummschalten" },
            deviceKind: "media",
            config: { command: { muted: true } },
          },
          {
            title: { en: "Unmute", de: "Ton einschalten" },
            sentence: {
              en: "Unmute {device}",
              de: "Ton auf {device} einschalten",
            },
            deviceKind: "media",
            config: { command: { muted: false } },
          },
        ],
      },
    },
    volume: {
      title: {
        en: "Set a player's volume",
        de: "Lautstärke eines Players einstellen",
      },
      config: z.strictObject({
        device: device.meta({ sends: { volume: 0 } }),
        capability,
        volume: percentField.meta({
          percent: true,
          ...fieldTitle({ en: "Volume", de: "Lautstärke" }),
        }),
      }),
      words: {
        sentence: {
          en: "Set {device}'s volume to {volume}",
          de: "Lautstärke von {device} auf {volume} einstellen",
        },
        // Add starts it at a level a room can talk over.
        presets: [
          {
            title: { en: "Set the volume", de: "Lautstärke einstellen" },
            config: { volume: 30 },
          },
        ],
      },
    },
    lights: {
      title: { en: "Switch lights", de: "Licht schalten" },
      config: z.strictObject({
        place: lightPlace,
        to: lightsChange.meta(fieldTitle({ en: "To", de: "Aktion" })),
      }),
      words: {
        sentence: {
          en: "{to} the lights in {place}",
          de: "Licht in {place}: {to}",
        },
        icon: "lightbulb",
        presets: [
          {
            title: { en: "Turn on the lights", de: "Licht einschalten" },
            sentence: {
              en: "Turn on the lights in {place}",
              de: "Licht in {place} einschalten",
            },
            config: { to: "on" },
          },
          {
            title: { en: "Turn off the lights", de: "Licht ausschalten" },
            sentence: {
              en: "Turn off the lights in {place}",
              de: "Licht in {place} ausschalten",
            },
            config: { to: "off" },
          },
          {
            title: {
              en: "Turn the lights on or off",
              de: "Licht ein- oder ausschalten",
            },
            sentence: {
              en: "Turn the lights in {place} on or off",
              de: "Licht in {place} ein- oder ausschalten",
            },
            config: { to: "toggle" },
          },
        ],
      },
    },
  },
} as const satisfies Record<PieceKind, Record<string, CorePiece>>;

/**
 * What a core step about one device sends it, the device step's command or
 * the volume step's level, or undefined for another piece.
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
  return undefined;
}

export type DeviceTriggerConfig = z.output<
  typeof corePieces.trigger.device.config
>;
export type PressTriggerConfig = z.output<
  typeof corePieces.trigger.press.config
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
