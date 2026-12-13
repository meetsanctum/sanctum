import {
  permissionIds,
  type AppWaitingUpdate,
  type Localized,
  type StaticManifest,
  type AppSettings,
} from "@meetsanctum/app-sdk";

import type { ActivityAuthor } from "../activity/activity.js";
import type { Outcome } from "../activity/schema.js";
import type { Principal } from "../auth/clients.js";
import type { EventsForApps } from "./events-for-apps.js";
import { ActionCallError } from "./errors.js";
import type { Gate } from "./gate.js";
import { permissionsRule, type AppGrants } from "./grants.js";
import {
  settingsChanges,
  settingsRule,
  type AppSettingsStore,
} from "./settings.js";

// What the household chooses for an installed app: its settings and its
// grants. Each change passes the gate and goes to the activity log with
// whoever made it, and so does a refusal.

type Chosen = {
  origin: string;
  manifest: StaticManifest;
  granted: string[];
  grantsRevision: number;
  waiting?: AppWaitingUpdate<Localized>;
};

export type AllowUpdateEffects = {
  // The activity entry goes in the transaction that grants what it needs.
  alongside: () => void;
  // If the installed version stays, it takes what it also asks for.
  applyGrants: () => void;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function createAppChoices<Entry extends Chosen>(options: {
  installed: ReadonlyMap<string, Entry>;
  gate: Gate;
  record: (
    appId: string,
    actionId: string,
    who: ActivityAuthor,
    outcome: Outcome,
    reason?: string,
    subjectId?: string,
  ) => unknown;
  settings: AppSettingsStore;
  // An app's settings as it reads them, which may fail as app code.
  settingsOf: (entry: Entry) => AppSettings;
  grants: AppGrants;
  eventsForApps: Pick<EventsForApps, "permissions" | "settings">;
  // Someone changed an app's settings.
  onSettings?: (appId: string, settings: AppSettings) => void;
  // Before a permission the app holds goes off, what it lets the app hold
  // outside the core, such as a broker account, is taken back; the switch
  // goes off only once it is. Nothing when there is nothing to take back;
  // rejects, leaving it on, when it cannot be.
  beforeOff?: (entry: Entry, permission: string) => Promise<void> | undefined;
  // Saving failed, and a fresh read confirms the same entry still holds
  // exactly its grants from before the save. Restore what pre-revocation
  // took away.
  onPermissionSaveFailed?: (entry: Entry, permission: string) => Promise<void>;
  // Someone granted an app a permission or took it away.
  onPermission?: (entry: Entry, permission: string, granted: boolean) => void;
  // Someone asked for an app again after it stopped for good: whether it can be.
  onRestart?: (entry: Entry) => boolean;
  // Someone asked to go back from an app's last update: whether it can.
  onGoBack?: (entry: Entry, copyId: string) => Promise<boolean>;
  // Someone allowed the version that waits, named by its id.
  onAllowUpdate?: (
    entry: Entry,
    id: string,
    effects: AllowUpdateEffects,
  ) => Promise<boolean | "unavailable">;
  // Someone turned an app off or on.
  onOff?: (entry: Entry, off: boolean) => void;
  // Tries again an update that waits for room.
  onRetryRoom: (entry: Entry, signal?: AbortSignal) => Promise<void>;
  log: (message: string) => void;
}) {
  const { installed, gate, record, log } = options;
  // The apps whose grant change waits for something taken back.
  const waiting = new Set<string>();

  function entryOf(appId: string) {
    const entry = installed.get(appId);
    if (!entry) {
      throw new ActionCallError("not_found");
    }
    return entry;
  }

  // Lets the change through the gate, recording a refusal.
  function admit(
    principal: Principal,
    appId: string,
    action: string,
    rule: Parameters<Gate["admit"]>[1],
  ): ActivityAuthor {
    const who = {
      personId: principal.person?.id,
      clientId: principal.client.id,
    };
    try {
      gate.admit(principal, rule);
    } catch (error) {
      if (error instanceof ActionCallError) {
        record(appId, action, who, "refused", error.code);
      }
      throw error;
    }
    return who;
  }

  // Someone grants an app one permission it asks for, or takes it away.
  // A running app hears it as permissions.changed, and one that needs it
  // pauses until it is back. A change takes effect at once, unless what
  // the permission let the app hold must be taken back first; meanwhile
  // another change for the app is a conflict. Answers what the app may do
  // now.
  // Starts an app again that its supervisor gave up on, which only someone can
  // do. Like its grants, it's the household's to choose, on every client.
  function restart(request: { principal: Principal; appId: string }) {
    const { principal, appId } = request;
    const entry = entryOf(appId);
    const who = admit(principal, appId, "restart", permissionsRule);
    if (!options.onRestart?.(entry)) {
      record(appId, "restart", who, "refused", "conflict");
      throw new ActionCallError("conflict");
    }
    record(appId, "restart", who, "ok");
  }

  // Goes back from an app's last update, losing what it has saved since, so the
  // client asks first. Like its grants, it's the household's to choose.
  async function goBack(request: {
    principal: Principal;
    appId: string;
    copyId: string;
  }) {
    const { principal, appId, copyId } = request;
    const entry = entryOf(appId);
    const who = admit(principal, appId, "go-back", permissionsRule);
    if (!(await options.onGoBack?.(entry, copyId))) {
      record(appId, "go-back", who, "refused", "conflict");
      throw new ActionCallError("conflict");
    }
    record(appId, "go-back", who, "ok");
  }

  // Allows the newer version that waits for what it newly needs, which the
  // client shows first, granting those and starting the update once it has
  // room. Like its grants, it's the household's to choose.
  async function allowUpdate(request: {
    principal: Principal;
    appId: string;
    id: string;
  }) {
    const { principal, appId, id } = request;
    const entry = entryOf(appId);
    const action = "allow-update";
    const who = admit(principal, appId, action, permissionsRule);
    const allowed = await options.onAllowUpdate?.(entry, id, {
      alongside: () => record(appId, action, who, "ok"),
      applyGrants() {
        const before = entry.granted;
        const granted = options.grants.of(entry.manifest);
        const added = granted.filter(
          (permission) => !before.includes(permission),
        );
        if (added.length === 0) return;
        entry.granted = granted;
        entry.grantsRevision += 1;
        options.eventsForApps.permissions(appId, before, granted);
        for (const permission of added) {
          options.onPermission?.(entry, permission, true);
        }
      },
    });
    if (allowed === "unavailable") {
      record(appId, action, who, "failed", "unavailable");
      throw new ActionCallError("unavailable");
    }
    if (!allowed) {
      record(appId, action, who, "refused", "conflict");
      throw new ActionCallError("conflict");
    }
  }

  // Turns an app off or on, in its settings. Like its grants, it's the household's
  // to choose, on every client. System apps stay on.
  function setOff(request: {
    principal: Principal;
    appId: string;
    off: boolean;
  }) {
    const { principal, appId, off } = request;
    const entry = entryOf(appId);
    const action = off ? "turn-off" : "turn-on";
    const who = admit(principal, appId, action, permissionsRule);
    if (entry.origin === "system") {
      record(appId, action, who, "refused", "forbidden");
      throw new ActionCallError("forbidden");
    }
    options.onOff?.(entry, off);
    record(appId, action, who, "ok");
  }

  async function setPermission(request: {
    principal: Principal;
    appId: string;
    permission: string;
    granted: boolean;
  }): Promise<string[]> {
    const { principal, appId, permission, granted } = request;
    const entry = entryOf(appId);
    const action = "permissions.update";
    const who = admit(principal, appId, action, permissionsRule);
    if (!permissionIds(entry.manifest.permissions).includes(permission)) {
      throw new ActionCallError("invalid_request");
    }
    if (waiting.has(appId)) {
      throw new ActionCallError("conflict");
    }
    const takingBack =
      !granted && entry.granted.includes(permission)
        ? options.beforeOff?.(entry, permission)
        : undefined;
    if (takingBack) {
      waiting.add(appId);
      try {
        await takingBack;
      } catch (error) {
        record(
          appId,
          action,
          who,
          "failed",
          "unavailable",
          `${permission} off`,
        );
        throw error;
      } finally {
        waiting.delete(appId);
      }
    }
    // The app may have been removed or replaced while the manager answered.
    if (installed.get(appId) !== entry) {
      throw new ActionCallError("not_found");
    }
    const previousGrants = [...entry.granted];
    const previousRevision = entry.grantsRevision;
    waiting.add(appId);
    try {
      let changed: boolean;
      let saved: string[];
      try {
        changed = options.grants.set(entry.manifest, permission, granted, () =>
          record(
            appId,
            action,
            who,
            "ok",
            undefined,
            `${permission} ${granted ? "on" : "off"}`,
          ),
        );
        saved = options.grants.of(entry.manifest);
      } catch (error) {
        if (takingBack && installed.get(appId) === entry) {
          try {
            const saved = options.grants.of(entry.manifest);
            if (
              installed.get(appId) === entry &&
              entry.grantsRevision === previousRevision &&
              saved.includes(permission) &&
              saved.length === previousGrants.length &&
              previousGrants.every((id) => saved.includes(id))
            )
              await options.onPermissionSaveFailed?.(entry, permission);
          } catch (recoveryError) {
            log(
              `apps: ${appId}'s permission recovery failed (${message(recoveryError)})`,
            );
          }
        }
        throw error;
      }
      if (changed || takingBack) {
        const before = entry.granted;
        entry.granted = saved;
        entry.grantsRevision += 1;
        options.eventsForApps.permissions(appId, before, entry.granted);
        options.onPermission?.(entry, permission, granted);
      }
      return [...entry.granted];
    } finally {
      waiting.delete(appId);
    }
  }

  return {
    // An installed app's settings, with its schema's defaults.
    settings(appId: string): AppSettings {
      return options.settingsOf(entryOf(appId));
    },

    // Someone changes some of an app's settings. Answers all its settings
    // now.
    updateSettings(request: {
      principal: Principal;
      appId: string;
      changes: unknown;
    }): AppSettings {
      const { principal, appId } = request;
      const entry = entryOf(appId);
      const action = "settings.update";
      const who = admit(principal, appId, action, settingsRule);
      const changes = settingsChanges.safeParse(request.changes);
      if (!changes.success) {
        throw new ActionCallError("invalid_request");
      }
      const { id, settings: schema } = entry.manifest;
      const before = options.settings.of(id, schema);
      let settings: AppSettings | undefined;
      try {
        settings = options.settings.change(id, schema, changes.data, () =>
          record(
            appId,
            action,
            who,
            "ok",
            undefined,
            Object.keys(changes.data).sort().join(","),
          ),
        );
      } catch (error) {
        log(`apps: ${appId}'s settings failed (${message(error)})`);
        throw new ActionCallError("app_failed");
      }
      if (!settings) {
        throw new ActionCallError("invalid_request");
      }
      // A running app hears it at once, as settings.changed.
      if (JSON.stringify(before) !== JSON.stringify(settings)) {
        options.eventsForApps.settings(appId, before, settings);
      }
      options.onSettings?.(appId, settings);
      return settings;
    },

    setPermission,
    restart,
    goBack,
    allowUpdate,
    setOff,

    /** Tries again each update that waits for room, one app at a time. */
    async retryRoomWaits(signal?: AbortSignal) {
      for (const entry of [...installed.values()]) {
        if (signal?.aborted) return;
        if (entry.waiting?.moreMemoryMb !== undefined) {
          await options.onRetryRoom(entry, signal);
        }
      }
    },
  };
}
