import type { DriverManifestInfo } from "./device-problems.js";
import { mapDriverWords } from "./driver-manifest-words.js";
import type { StaticManifest } from "./index.js";
import type { Language } from "./languages.js";
import {
  hasLanguage,
  picked,
  type Localized,
  type Picked,
} from "./localized.js";
import type { PermissionInfo } from "./permissions.js";
import { pickSchemaWords, untranslatedSchemaWords } from "./schema-words.js";
import type { SettingsSchema } from "./settings.js";
import {
  pickWidgetContent,
  untranslatedCardWords,
  type WidgetContent,
} from "./widgets.js";
import type { PiecePreset, PieceWords } from "./workflows.js";

// An app's manifest as a client, an app's page or an AI agent gets it: each
// of its words picked in one language, English where the app has none in
// it. The core picks; only the manifest it keeps holds every language.

/** A manifest with its words in one language (GET /api/apps/:appId/manifest). */
export type ManifestInfo = Omit<Picked<StaticManifest>, "driver"> & {
  driver: DriverManifestInfo | null;
};

type PickWords = (words: Localized, path: string) => string;

type ManifestMapper = {
  word: PickWords;
  schema: <Schema>(schema: Schema, path: string) => Schema;
  card: (content: WidgetContent, path: string) => Picked<WidgetContent>;
};

/** A manifest's words in a language. */
export function pickManifest(
  manifest: StaticManifest,
  language: Language,
): ManifestInfo {
  return mapManifestWords(manifest, {
    word: (words) => picked(words, language),
    schema: (schema) => pickSchemaWords(schema, language),
    card: (card) => pickWidgetContent(card, language),
  });
}

// The picker and translation checks visit the same fields.
function mapManifestWords(
  manifest: StaticManifest,
  { word, schema, card }: ManifestMapper,
): ManifestInfo {
  const titled = <Each extends { title: Localized }>(
    each: Each,
    at: string,
  ) => ({
    ...each,
    title: word(each.title, `${at}.title`),
  });
  const piece = <
    Each extends { words: PieceWords<Localized> | null | undefined },
  >(
    each: Each,
    at: string,
  ) => ({
    ...each,
    words:
      each.words == null
        ? each.words
        : mapPieceWords(each.words, word, `${at}.words`),
  });
  const { provides } = manifest;
  return {
    ...manifest,
    name: word(manifest.name, "name"),
    // Missing from a manifest written before apps had summaries.
    summary:
      manifest.summary == null ? null : word(manifest.summary, "summary"),
    permissions: manifest.permissions.map((request) =>
      mapPermission(request, word),
    ),
    settings: manifest.settings && mapSettings(manifest.settings, word),
    actions: manifest.actions.map(({ aboutDevice, ...action }) => {
      const at = `actions[${action.id}]`;
      return {
        ...titled(action, at),
        input: schema(action.input, `${at}.input`),
        output: schema(action.output, `${at}.output`),
        ...(aboutDevice && {
          aboutDevice: {
            done: word(aboutDevice.done, `${at}.aboutDevice.done`),
          },
        }),
      };
    }),
    events: manifest.events.map((event) => ({
      ...event,
      payload: schema(event.payload, `events[${event.id}].payload`),
    })),
    driver: manifest.driver && mapDriverWords(manifest.driver, word),
    provides: {
      ...provides,
      entities: provides.entities.map((type) => {
        const at = `provides.entities[${type.id}]`;
        return {
          ...titled(type, at),
          state: schema(type.state, `${at}.state`),
        };
      }),
      widgets: provides.widgets.map((widget) => {
        const at = `provides.widgets[${widget.id}]`;
        return {
          ...titled(widget, at),
          preview: card(widget.preview, `${at}.preview`),
        };
      }),
      roomSections: provides.roomSections.map((section) => {
        const at = `provides.roomSections[${section.id}]`;
        return {
          ...titled(section, at),
          preview:
            section.preview?.map((tile, index) => ({
              ...tile,
              name: word(tile.name, `${at}.preview[${index}].name`),
            })) ?? null,
        };
      }),
      devicePages: provides.devicePages.map((page) =>
        titled(page, `provides.devicePages[${page.id}]`),
      ),
      triggers: provides.triggers.map((trigger) => {
        const at = `provides.triggers[${trigger.id}]`;
        return {
          ...piece(titled(trigger, at), at),
          config: schema(trigger.config, `${at}.config`),
        };
      }),
      conditions: provides.conditions.map((condition) =>
        piece(condition, `provides.conditions[${condition.id}]`),
      ),
      steps: provides.steps.map((step) =>
        piece(step, `provides.steps[${step.id}]`),
      ),
    },
  };
}

/** How Automations words a piece, in a language. */
export function pickPieceWords(
  words: PieceWords<Localized>,
  language: Language,
): PieceWords {
  return mapPieceWords(words, (each) => picked(each, language), "words");
}

function mapPieceWords(
  words: PieceWords<Localized>,
  pick: PickWords,
  at: string,
): PieceWords {
  const card = (
    each: PiecePreset<Localized>["card"],
    path: string,
  ): PiecePreset["card"] =>
    each && {
      name: pick(each.name, `${path}.name`),
      ...(each.specifics === undefined
        ? {}
        : { specifics: pick(each.specifics, `${path}.specifics`) }),
    };
  const optional = (each: Localized | undefined, path: string) =>
    each === undefined ? undefined : pick(each, path);
  return {
    ...words,
    sentence: optional(words.sentence, `${at}.sentence`),
    card: card(words.card, `${at}.card`),
    presets: words.presets?.map((preset, index) => {
      const path = `${at}.presets[${index}]`;
      return {
        ...preset,
        title: pick(preset.title, `${path}.title`),
        sentence: optional(preset.sentence, `${path}.sentence`),
        card: card(preset.card, `${path}.card`),
      };
    }),
    preview:
      words.preview &&
      Object.fromEntries(
        Object.entries(words.preview).map(([token, value]) => [
          token,
          pick(value, `${at}.preview.${token}`),
        ]),
      ),
  };
}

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
  const at = `permissions[${request.id}]`;
  return {
    ...request,
    reason: pick(request.reason, `${at}.reason`),
    asked: request.asked == null ? null : pick(request.asked, `${at}.asked`),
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
        ([name, { title, description, options, ...setting }]) => {
          const at = `settings.${name}`;
          return [
            name,
            {
              ...setting,
              title: pick(title, `${at}.title`),
              ...(description === undefined
                ? {}
                : { description: pick(description, `${at}.description`) }),
              ...(setting.enum === undefined || options === undefined
                ? {}
                : {
                    options: Object.fromEntries(
                      setting.enum.map((value) => [
                        value,
                        pick(options[value]!, `${at}.options.${value}`),
                      ]),
                    ),
                  }),
            },
          ];
        },
      ),
    ),
  };
}

/**
 * Where a manifest's words have no text of their own in a language, such as
 * actions[weather.refresh].title: a plain string is English only. For an
 * app's tests, which name each word a translation is missing for.
 */
export function untranslatedWords(
  manifest: StaticManifest,
  language: Language,
): string[] {
  const missing: string[] = [];
  mapManifestWords(manifest, {
    word(words, path) {
      if (!hasLanguage(words, language)) missing.push(path);
      return picked(words, language);
    },
    schema(schema, path) {
      for (const at of untranslatedSchemaWords(schema, language)) {
        missing.push(`${path}${at}`);
      }
      return schema;
    },
    card(card, path) {
      for (const at of untranslatedCardWords(card, language)) {
        missing.push(`${path}.${at}`);
      }
      return pickWidgetContent(card, language);
    },
  });
  return missing;
}
