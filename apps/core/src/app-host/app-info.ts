import {
  appBackdropSchema,
  pausedBy,
  picked,
  pickPermission,
  pickSettings,
  type Language,
  type Localized,
  type AppInfo,
  type AppRun,
  type AppRunUpdate,
  type AppState,
  type AppWait,
  type AppWaitingUpdate,
  type SettingsSchema,
  type StaticManifest,
} from "@meetsanctum/app-sdk";

import type { Supervision } from "./supervisor.js";
import type { InstalledApp } from "./installed.js";
import type { AppUpdates } from "./updates.js";

function backdropOf(manifest: StaticManifest): Pick<AppInfo, "backdrop"> {
  const backdrop = appBackdropSchema.safeParse(manifest.backdrop);
  return backdrop.success ? { backdrop: backdrop.data } : {};
}

// How a driver adds devices, from the hooks it declares.
function addsOf(manifest: StaticManifest): Pick<AppInfo, "adds"> {
  const hooks: readonly string[] = manifest.driver?.hooks ?? [];
  const joins = hooks.includes("pairing");
  const finds = hooks.includes("add");
  if (!joins && !finds) return {};
  return {
    adds: {
      ...(joins ? { joins: true as const } : {}),
      ...(finds ? { finds: true as const } : {}),
    },
  };
}

// An installed app as clients see it (GET /api/apps), with its words in
// their language: what it is, what it asks for and holds now, whether it
// runs, and what it brings to the home.
// The rest of its manifest, such as its previews and its pieces' words, is
// for its settings page, which reads it on its own
// (GET /api/apps/:appId/manifest).
export function appInfoOf(
  manifest: StaticManifest,
  now: {
    granted: readonly string[];
    state: AppState;
    settings: SettingsSchema<Localized> | null;
  },
  language: Language,
): AppInfo {
  const pick = (words: Localized) => picked(words, language);
  return {
    id: manifest.id,
    name: pick(manifest.name),
    version: manifest.version,
    ...(language === "en" ? {} : { language }),
    ...(manifest.oldestPage ? { oldestPage: manifest.oldestPage } : {}),
    icon: manifest.icon,
    // Only colours: a sanctum-app.json is the package's word, unchecked
    // until here, and the shell paints the page with them. Missing from a
    // manifest written before apps could name their colours.
    ...backdropOf(manifest),
    pages: [...manifest.pages],
    permissions: [...now.granted],
    requests: manifest.permissions.map((request) =>
      pickPermission(request, language),
    ),
    state: now.state,
    ...addsOf(manifest),
    settings: now.settings && pickSettings(now.settings, language),
    provides: {
      entities: manifest.provides.entities.map(({ id, title }) => ({
        id,
        title: pick(title),
      })),
      widgets: manifest.provides.widgets.map(
        ({ preview: _, title, ...widget }) => ({
          ...widget,
          title: pick(title),
        }),
      ),
      roomSections: manifest.provides.roomSections.map(
        ({ preview: _, title, ...section }) => ({
          ...section,
          title: pick(title),
        }),
      ),
      devicePages: manifest.provides.devicePages.map((page) => ({
        ...page,
        title: pick(page.title),
      })),
    },
  };
}

/** What the core knows of an installed app that says whether it runs. */
type Installed = {
  manifest: StaticManifest;
  // The folder of the build it runs.
  apartIn?: string;
  origin?: string;
  granted: readonly string[];
  settings: SettingsSchema<Localized> | null;
  off?: boolean;
  waiting?: AppWaitingUpdate<Localized>;
  supervision: Pick<
    Supervision,
    | "phase"
    | "since"
    | "isFirstStart"
    | "isAdding"
    | "waitingFor"
    | "failures"
    | "lastFailure"
    | "quiet"
    | "attention"
  >;
};

/**
 * Whether an installed app runs: off once someone turned it off; paused while
 * a permission it needs is off; otherwise as its supervisor has it
 * (supervisor.ts).
 */
export function appStateOf(entry: Installed): AppState {
  if (entry.off) {
    return "off";
  }
  if (pausedBy(entry.manifest.permissions, entry.granted).length > 0) {
    return "paused";
  }
  return entry.supervision.phase;
}

// Only clients that predate waitingCode display these English reasons.
const waitText = {
  updateTurn: "Waiting for its turn to update",
  goBackTurn: "Waiting for its turn to go back",
  dataBack: "Waiting for its data to come back",
  reachDevices: "Waiting for an update that lets it reach your devices",
};

function waitOf(
  wait: AppWait<Localized> | undefined,
  language: Language,
): Pick<AppRun, "waitingFor" | "waitingCode"> {
  if (wait === undefined) return {};
  if (wait.code === "own") {
    return { waitingFor: picked(wait.words, language) };
  }
  return { waitingFor: waitText[wait.code], waitingCode: wait.code };
}

// More of its state, as its supervisor has it.
function runOf(
  { supervision }: Installed,
  update: AppRunUpdate | undefined,
  language: Language,
): AppRun {
  const wait = supervision.waitingFor;
  return {
    ...(update ? { update } : {}),
    since: supervision.since.toISOString(),
    ...(supervision.isFirstStart ? { isFirstStart: true as const } : {}),
    ...(supervision.isFirstStart && supervision.isAdding
      ? { isAdding: true as const }
      : {}),
    ...waitOf(wait, language),
    ...(supervision.phase === "waiting" && wait?.code === "own"
      ? { ownWait: true as const }
      : {}),
    ...(supervision.failures.length > 0
      ? { failures: supervision.failures.length }
      : {}),
    ...(supervision.lastFailure
      ? { lastFailure: supervision.lastFailure }
      : {}),
    ...(supervision.quiet ? { quiet: true as const } : {}),
    ...(supervision.attention ? { attention: true as const } : {}),
  };
}

/** An installed app as clients see it now, in their language. */
export function installedInfoOf(
  entry: Installed,
  update: AppRunUpdate | undefined,
  language: Language,
): AppInfo {
  const { waiting } = entry;
  return {
    ...appInfoOf(
      entry.manifest,
      {
        granted: entry.granted,
        state: appStateOf(entry),
        settings: entry.settings,
      },
      language,
    ),
    ...(entry.apartIn ? { build: entry.apartIn } : {}),
    run: runOf(entry, update, language),
    ...(waiting
      ? {
          waiting: {
            ...waiting,
            needs: waiting.needs.map((request) =>
              pickPermission(request, language),
            ),
          },
        }
      : {}),
    ...(entry.origin === "system" ? { alwaysOn: true as const } : {}),
  };
}

export function createAppViews(
  installed: ReadonlyMap<string, InstalledApp>,
  options: {
    language: () => Language;
    updates: Pick<AppUpdates, "shownFor">;
  },
) {
  return {
    /** One installed app as clients list it, in a client's language or the home's screens'. */
    info(appId: string, language = options.language()): AppInfo | undefined {
      const entry = installed.get(appId);
      return entry
        ? installedInfoOf(entry, options.updates.shownFor(appId), language)
        : undefined;
    },

    list(language = options.language()) {
      return Array.from(installed.values(), (entry) => ({
        ...installedInfoOf(
          entry,
          options.updates.shownFor(entry.manifest.id),
          language,
        ),
        origin: entry.origin,
      }));
    },

    /** Effective run state without the localized app list or update records. */
    runStates() {
      return Array.from(installed.values(), (entry) => {
        const code = entry.supervision.waitingFor?.code;
        return {
          state: appStateOf(entry),
          waitingCode: code === "own" ? undefined : code,
        };
      });
    },
  };
}

/**
 * Tells clients an installed app changed, through `onApp`, which gets it as
 * clients reading each language see it: a listener that fails is logged, so
 * it never undoes or fails the change it announces.
 */
export function announcerOf(
  onApp:
    | ((app: (language: Language) => AppInfo) => void | Promise<void>)
    | undefined,
  log: (message: string) => void,
  // How its update stands, which isn't the entry's to know.
  updateOf: (entry: Installed) => AppRunUpdate | undefined,
) {
  return (entry: Installed) => {
    const failed = (error: unknown) =>
      log(
        `apps: ${entry.manifest.id}'s change was not announced (${error instanceof Error ? error.message : String(error)})`,
      );
    try {
      const update = updateOf(entry);
      const views = new Map<Language, AppInfo>();
      const pending = onApp?.((language) => {
        let view = views.get(language);
        if (!view) {
          view = installedInfoOf(entry, update, language);
          views.set(language, view);
        }
        return view;
      });
      if (pending instanceof Promise) pending.catch(failed);
    } catch (error) {
      failed(error);
    }
  };
}
