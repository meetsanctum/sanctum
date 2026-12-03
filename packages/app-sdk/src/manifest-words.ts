import { pickDriverWords, type DriverManifestInfo } from "./device-problems.js";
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
import { pickWidgetContent, untranslatedCardWords } from "./widgets.js";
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
      widgets: provides.widgets.map((widget) => ({
        ...titled(widget),
        preview: pickWidgetContent(widget.preview, language),
      })),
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
  const check = (words: Localized | null | undefined, path: string) => {
    if (words != null && !hasLanguage(words, language)) missing.push(path);
  };
  const schema = (each: unknown, path: string) => {
    for (const at of untranslatedSchemaWords(each, language)) {
      missing.push(`${path}${at}`);
    }
  };
  const piece = (
    words: PieceWords<Localized> | null | undefined,
    at: string,
  ) => {
    if (words == null) return;
    const card = (each: PiecePreset<Localized>["card"], path: string) => {
      check(each?.name, `${path}.card.name`);
      check(each?.specifics, `${path}.card.specifics`);
    };
    check(words.sentence, `${at}.words.sentence`);
    card(words.card, `${at}.words`);
    words.presets?.forEach((preset, index) => {
      const path = `${at}.words.presets[${index}]`;
      check(preset.title, `${path}.title`);
      check(preset.sentence, `${path}.sentence`);
      card(preset.card, path);
    });
    for (const [token, value] of Object.entries(words.preview ?? {})) {
      check(value, `${at}.words.preview.${token}`);
    }
  };
  const { provides, driver } = manifest;

  check(manifest.name, "name");
  check(manifest.summary, "summary");
  for (const request of manifest.permissions) {
    check(request.reason, `permissions[${request.id}].reason`);
    check(request.asked, `permissions[${request.id}].asked`);
  }
  for (const [name, setting] of Object.entries(
    manifest.settings?.properties ?? {},
  )) {
    const at = `settings.${name}`;
    check(setting.title, `${at}.title`);
    check(setting.description, `${at}.description`);
    for (const value of setting.enum ?? []) {
      check(setting.options?.[value], `${at}.options.${value}`);
    }
  }
  for (const action of manifest.actions) {
    const at = `actions[${action.id}]`;
    check(action.title, `${at}.title`);
    check(action.aboutDevice?.done, `${at}.aboutDevice.done`);
    schema(action.input, `${at}.input`);
    schema(action.output, `${at}.output`);
  }
  for (const event of manifest.events) {
    schema(event.payload, `events[${event.id}].payload`);
  }
  for (const [id, problem] of Object.entries(driver?.problems ?? {})) {
    check(problem.words, `driver.problems.${id}.words`);
    check(problem.repair?.help, `driver.problems.${id}.repair.help`);
  }
  for (const [id, question] of Object.entries(driver?.questions ?? {})) {
    const at = `driver.questions.${id}`;
    check(question.label, `${at}.label`);
    check(question.help, `${at}.help`);
    check(question.placeholder, `${at}.placeholder`);
    check(question.lasts?.again, `${at}.lasts.again`);
    for (const [code, words] of Object.entries(question.refusals)) {
      check(words, `${at}.refusals.${code}`);
    }
  }
  for (const [code, words] of Object.entries(driver?.refusals ?? {})) {
    check(words, `driver.refusals.${code}`);
  }
  check(driver?.addHelp, "driver.addHelp");
  for (const type of provides.entities) {
    check(type.title, `provides.entities[${type.id}].title`);
    schema(type.state, `provides.entities[${type.id}].state`);
  }
  for (const widget of provides.widgets) {
    const at = `provides.widgets[${widget.id}]`;
    check(widget.title, `${at}.title`);
    for (const path of untranslatedCardWords(widget.preview, language)) {
      missing.push(`${at}.preview.${path}`);
    }
  }
  for (const section of provides.roomSections) {
    const at = `provides.roomSections[${section.id}]`;
    check(section.title, `${at}.title`);
    section.preview?.forEach((tile, index) =>
      check(tile.name, `${at}.preview[${index}].name`),
    );
  }
  for (const page of provides.devicePages) {
    check(page.title, `provides.devicePages[${page.id}].title`);
  }
  for (const trigger of provides.triggers) {
    const at = `provides.triggers[${trigger.id}]`;
    check(trigger.title, `${at}.title`);
    piece(trigger.words, at);
    schema(trigger.config, `${at}.config`);
  }
  for (const condition of provides.conditions) {
    piece(condition.words, `provides.conditions[${condition.id}]`);
  }
  for (const step of provides.steps) {
    piece(step.words, `provides.steps[${step.id}]`);
  }
  return missing;
}
