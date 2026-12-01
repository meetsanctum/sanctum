import { pickDriverWords, type DriverManifestInfo } from "./device-problems.js";
import type { StaticManifest } from "./index.js";
import type { Language } from "./languages.js";
import { picked, type Localized, type Picked } from "./localized.js";
import type { PermissionInfo } from "./permissions.js";
import { pickSchemaWords } from "./schema-words.js";
import type { SettingsSchema } from "./settings.js";
import type { PiecePreset, PieceWords } from "./workflows.js";

// An app's manifest as a client, an app's page or an AI agent gets it: each
// of its words picked in one language, English where the app has none in
// it. The core picks; only the manifest it keeps holds every language.

/** A manifest with its words in one language (GET /api/apps/:appId/manifest). */
export type ManifestInfo = Omit<Picked<StaticManifest>, "driver"> & {
  driver: DriverManifestInfo | null;
};

/** A manifest's words in a language. */
export function pickManifest(
  manifest: StaticManifest,
  language: Language,
): ManifestInfo {
  const pick: PickWords = (words) => picked(words, language);
  const schema = <Schema>(each: Schema) => pickSchemaWords(each, language);
  const titled = <Each extends { title: Localized }>(each: Each) => ({
    ...each,
    title: pick(each.title),
  });
  const piece = <
    Each extends { words: PieceWords<Localized> | null | undefined },
  >(
    each: Each,
  ) => ({
    ...each,
    words:
      each.words == null ? each.words : pickPieceWords(each.words, language),
  });
  const { provides } = manifest;
  return {
    ...manifest,
    name: pick(manifest.name),
    // Missing from a manifest written before apps had summaries.
    summary: manifest.summary == null ? null : pick(manifest.summary),
    driver: manifest.driver && pickDriverWords(manifest.driver, language),
    permissions: manifest.permissions.map((request) =>
      mapPermission(request, pick),
    ),
    settings: manifest.settings && mapSettings(manifest.settings, pick),
    actions: manifest.actions.map(({ aboutDevice, ...action }) => ({
      ...action,
      title: pick(action.title),
      input: schema(action.input),
      output: schema(action.output),
      ...(aboutDevice ? { aboutDevice: { done: pick(aboutDevice.done) } } : {}),
    })),
    events: manifest.events.map((event) => ({
      ...event,
      payload: schema(event.payload),
    })),
    provides: {
      ...provides,
      entities: provides.entities.map((type) => ({
        ...titled(type),
        state: schema(type.state),
      })),
      widgets: provides.widgets.map(titled),
      roomSections: provides.roomSections.map((section) => ({
        ...titled(section),
        preview:
          section.preview?.map((tile) => ({
            ...tile,
            name: pick(tile.name),
          })) ?? null,
      })),
      devicePages: provides.devicePages.map(titled),
      triggers: provides.triggers.map((trigger) => ({
        ...piece(titled(trigger)),
        config: schema(trigger.config),
      })),
      conditions: provides.conditions.map(piece),
      steps: provides.steps.map(piece),
    },
  };
}

/** How Automations words a piece, in a language. */
export function pickPieceWords(
  words: PieceWords<Localized>,
  language: Language,
): PieceWords {
  const pick: PickWords = (each) => picked(each, language);
  const card = (each: PiecePreset<Localized>["card"]): PiecePreset["card"] =>
    each && {
      name: pick(each.name),
      ...(each.specifics === undefined
        ? {}
        : { specifics: pick(each.specifics) }),
    };
  const optional = (each: Localized | undefined) =>
    each === undefined ? undefined : pick(each);
  return {
    ...words,
    sentence: optional(words.sentence),
    card: card(words.card),
    presets: words.presets?.map((preset) => ({
      ...preset,
      title: pick(preset.title),
      sentence: optional(preset.sentence),
      card: card(preset.card),
    })),
    preview:
      words.preview &&
      Object.fromEntries(
        Object.entries(words.preview).map(([token, value]) => [
          token,
          pick(value),
        ]),
      ),
  };
}

type PickWords = (words: Localized) => string;

/** A permission an app asks for, with its words in a language. */
export function pickPermission(
  request: PermissionInfo<Localized>,
  language: Language,
): PermissionInfo {
  return mapPermission(request, (words) => picked(words, language));
}

function mapPermission(
  request: PermissionInfo<Localized>,
  pick: PickWords,
): PermissionInfo {
  return {
    ...request,
    reason: pick(request.reason),
    asked: request.asked == null ? null : pick(request.asked),
  };
}

/** An app's settings schema, with its words in a language. */
export function pickSettings(
  schema: SettingsSchema<Localized>,
  language: Language,
): SettingsSchema {
  return mapSettings(schema, (words) => picked(words, language));
}

function mapSettings(
  schema: SettingsSchema<Localized>,
  pick: PickWords,
): SettingsSchema {
  return {
    ...schema,
    properties: Object.fromEntries(
      Object.entries(schema.properties).map(
        ([name, { title, description, options, ...setting }]) => [
          name,
          {
            ...setting,
            title: pick(title),
            ...(description === undefined
              ? {}
              : { description: pick(description) }),
            ...(setting.enum === undefined || options === undefined
              ? {}
              : {
                  options: Object.fromEntries(
                    setting.enum.map((value) => [value, pick(options[value]!)]),
                  ),
                }),
          },
        ],
      ),
    ),
  };
}
