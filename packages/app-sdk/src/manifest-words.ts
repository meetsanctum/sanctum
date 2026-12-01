import type { StaticManifest } from "./index.js";
import type { Language } from "./languages.js";
import { picked, type Localized, type Picked } from "./localized.js";
import type { PermissionInfo } from "./permissions.js";
import type { SettingsSchema } from "./settings.js";

// An app's manifest as a client, an app's page or an AI agent gets it: each
// of its words picked in one language, English where the app has none in
// it. The core picks; only the manifest it keeps holds every language.

/** A manifest with its words in one language (GET /api/apps/:appId/manifest). */
export type ManifestInfo = Picked<StaticManifest>;

/** A manifest's words in a language. */
export function pickManifest(
  manifest: StaticManifest,
  language: Language,
): ManifestInfo {
  const pick = (words: Localized) => picked(words, language);
  const titled = <Each extends { title: Localized }>(each: Each) => ({
    ...each,
    title: pick(each.title),
  });
  const { provides } = manifest;
  return {
    ...manifest,
    name: pick(manifest.name),
    summary: manifest.summary === null ? null : pick(manifest.summary),
    permissions: manifest.permissions.map((request) =>
      pickPermission(request, language),
    ),
    settings: manifest.settings && pickSettings(manifest.settings, language),
    actions: manifest.actions.map(({ aboutDevice, ...action }) => ({
      ...action,
      title: pick(action.title),
      ...(aboutDevice ? { aboutDevice: { done: pick(aboutDevice.done) } } : {}),
    })),
    provides: {
      ...provides,
      entities: provides.entities.map(titled),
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
      triggers: provides.triggers.map(titled),
    },
  };
}

/** A permission an app asks for, with its words in a language. */
export function pickPermission(
  request: PermissionInfo<Localized>,
  language: Language,
): PermissionInfo {
  return {
    ...request,
    reason: picked(request.reason, language),
    asked: request.asked === null ? null : picked(request.asked, language),
  };
}

/** An app's settings schema, with its words in a language. */
export function pickSettings(
  schema: SettingsSchema<Localized>,
  language: Language,
): SettingsSchema {
  const pick = (words: Localized) => picked(words, language);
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
            ...(options === undefined
              ? {}
              : {
                  options: Object.fromEntries(
                    Object.entries(options).map(([value, words]) => [
                      value,
                      pick(words),
                    ]),
                  ),
                }),
          },
        ],
      ),
    ),
  };
}
