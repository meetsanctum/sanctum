import {
  activityReadPermission,
  aiAssistantPermission,
  announcePermission,
  historyReadPermission,
} from "./ai-agents.js";
import type { CapabilityKind } from "./devices.js";
import { serviceLanGrant } from "./service-lan.js";
import { lanRange } from "./lan.js";
import type { Language } from "./languages.js";
import { turnOnType } from "./lights.js";
import { modelsUsePermission } from "./models.js";
import { moodType } from "./moods.js";
import { outsideHistoryPermission, outsideReadPermission } from "./outside.js";
import { de } from "./permission-words.de.js";
import { en } from "./permission-words.en.js";
import { forecastType, sunType } from "./weather.js";
import type { Words } from "./words.js";

// How Sanctum names each permission, the same for every app: a permission's
// id means nothing to a household, and the app's reason says why it asks,
// not what it may do. So an app's settings page shows Sanctum's title for
// what the permission lets it do, a line of detail where one helps, and an
// icon, then the app's reason. Every client says the same, in its language
// (permission-words.<id>.ts).

/** The icons a permission may have, as Lucide names them; the shell draws each. */
export const permissionIcons = [
  "door-closed",
  "map-pin",
  "users",
  "lightbulb",
  "toggle-right",
  "circle-dot",
  "thermometer",
  "activity",
  "square-plus",
  "workflow",
  "globe",
  "radio-tower",
  "radar",
  "network",
  "share-2",
  "shield",
  "list",
  "history",
  "tv",
  "sparkles",
  "mic",
  "bot",
  "megaphone",
  "flame",
  "zap",
] as const;
export type PermissionIcon = (typeof permissionIcons)[number];

export type PermissionWords = {
  /** What it lets the app do, such as "Control your lights". */
  title: string;
  /** A line under it where one helps, such as who may hold it. */
  detail: string | null;
  /**
   * Which one it is, where permissions share a title and detail, as a
   * network's ports do: the title and detail naming it, which an app's
   * settings show to tell their switches apart, while the Add sheet shows
   * the shared ones once.
   */
  specific?: { title: string; detail: string };
  icon: PermissionIcon;
};

const tables: { readonly [L in Language]: Words<typeof en> } = { en, de };

// Seeing and controlling devices of a kind share its icon.
const kindIcons: Record<CapabilityKind, PermissionIcon> = {
  light: "lightbulb",
  switch: "toggle-right",
  button: "circle-dot",
  sensor: "thermometer",
  motion: "activity",
  contact: "door-closed",
  media: "tv",
  audio: "mic",
  thermostat: "flame",
  power: "zap",
};

const serviceIcons: Record<keyof typeof en.services, PermissionIcon> = {
  zigbee2mqtt: "radio-tower",
  ollama: "sparkles",
};

// Services known by their makers' names, the same in every language.
const serviceNames: Record<string, string> = {
  mosquitto: "Mosquitto",
  "matter-server": "Matter Server",
};
const serviceName = (id: string) =>
  Object.hasOwn(serviceNames, id) ? serviceNames[id]! : id;

// The standard types other apps read, by the words for what they hold.
const sharedTypes: Record<string, keyof typeof en.shared> = {
  [sunType.id]: "sun",
  [forecastType.id]: "forecast",
  [turnOnType.id]: "turnOn",
  [moodType.id]: "mood",
};

type Fixed = {
  words: (
    words: Words<typeof en>,
  ) => string | { title: string; detail: string };
  icon: PermissionIcon;
};

const fixed: Record<string, Fixed> = {
  "history.read:sensor": {
    words: (words) => words.sensorHistory,
    icon: "history",
  },
  "places.read": { words: (words) => words.places, icon: "door-closed" },
  "places.location": { words: (words) => words.location, icon: "map-pin" },
  [outsideReadPermission]: {
    words: (words) => words.outside,
    icon: "thermometer",
  },
  [outsideHistoryPermission]: {
    words: (words) => words.outsideHistory,
    icon: "history",
  },
  "people.read": { words: (words) => words.people, icon: "users" },
  // Areas of the core's AI agents can use (ai-agents.ts); no app asks for them.
  [activityReadPermission]: { words: (words) => words.activity, icon: "list" },
  [historyReadPermission]: { words: (words) => words.history, icon: "history" },
  [announcePermission]: { words: (words) => words.announce, icon: "megaphone" },
  "devices.register": {
    words: (words) => words.register,
    icon: "square-plus",
  },
  "workflows.manage": { words: (words) => words.workflows, icon: "workflow" },
  [modelsUsePermission]: { words: (words) => words.models, icon: "sparkles" },
  [aiAssistantPermission]: { words: (words) => words.assistant, icon: "bot" },
};

const has = <T extends object>(
  table: T,
  key: string,
): key is Extract<keyof T, string> => Object.hasOwn(table, key);

const shown = (
  words: string | { title: string; detail?: string },
  icon: PermissionIcon,
): PermissionWords =>
  typeof words === "string"
    ? { title: words, detail: null, icon }
    : { title: words.title, detail: words.detail ?? null, icon };

/**
 * How Sanctum names a permission in a language; one it doesn't know keeps
 * its id.
 */
export function permissionWords(
  language: Language,
  id: string,
): PermissionWords {
  const words = tables[language];
  if (Object.hasOwn(fixed, id)) {
    const known = fixed[id]!;
    return shown(known.words(words), known.icon);
  }
  const colon = id.indexOf(":");
  const kind = colon === -1 ? id : id.slice(0, colon);
  const rest = colon === -1 ? "" : id.slice(colon + 1);
  if (kind === "devices.read" && has(words.reads, rest)) {
    return shown(words.reads[rest], kindIcons[rest]);
  }
  if (kind === "devices.control" && has(words.controls, rest)) {
    return shown(words.controls[rest], kindIcons[rest]);
  }
  if (kind === "net" && rest) return shown(words.reach(rest), "globe");
  if (kind === "discover" && rest.startsWith("mdns:")) {
    return shown(words.discover, "radar");
  }
  const grant = serviceLanGrant(id);
  if (grant)
    return shown(
      words.serviceLan[grant.scope](serviceName(grant.service)),
      "network",
    );
  const range = lanRange(id);
  if (range !== null) {
    const { from, to } = range;
    return {
      ...shown(words.lan, "network"),
      specific:
        from === to
          ? {
              title: words.lan.onPort(from),
              detail: words.lan.detailOnPort(from),
            }
          : {
              title: words.lan.onPorts(from, to),
              detail: words.lan.detailOnPorts(from, to),
            },
    };
  }
  if (kind === "services" && rest) {
    if (has(words.services, rest)) {
      return shown(words.services[rest], serviceIcons[rest]);
    }
    return shown(words.useService(serviceName(rest)), "radio-tower");
  }
  if (kind === "entities.read" && rest) {
    return shown(
      Object.hasOwn(sharedTypes, rest)
        ? words.shared[sharedTypes[rest]!]
        : words.readShared(rest),
      "share-2",
    );
  }
  return shown(id, "shield");
}

/**
 * What a service keeps on Sanctum beyond the app's own data, in a language,
 * where it's more, as AI models are; null for the rest.
 */
export function serviceStorageWords(
  language: Language,
  service: string,
): string | null {
  const { serviceStorage } = tables[language];
  return has(serviceStorage, service) ? serviceStorage[service] : null;
}
