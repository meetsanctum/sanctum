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
  return mapManifestWords(manifest, (words) => picked(words, language));
}

type PickWords = (words: Localized) => string;

/** Whether the manifest uses translation objects in its display fields. */
export function hasLocalizedManifestWords(manifest: StaticManifest) {
  let hasObjects = false;
  mapManifestWords(manifest, (words) => {
    if (typeof words !== "string") hasObjects = true;
    return picked(words, "en");
  });
  return hasObjects;
}

function mapManifestWords(
  manifest: StaticManifest,
  pick: PickWords,
): ManifestInfo {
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
      mapPermission(request, pick),
    ),
    settings: manifest.settings && mapSettings(manifest.settings, pick),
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
