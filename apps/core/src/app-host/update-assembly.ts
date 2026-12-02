import type { Activity } from "../activity/activity.js";
import type { CoreDatabase } from "../database.js";
import { createAppGrants } from "./grants.js";
import { loadApartPackage } from "./loader.js";
import { createAppsOff } from "./off.js";
import { updateRoom } from "./room-waits.js";
import { createAppSettings } from "./settings.js";
import { createAppUpdates, type AppUpdateManager } from "./updates.js";
import { createAppVersions } from "./versions.js";
import { createWaitingUpdates } from "./waiting.js";

type UpdatesOptions = Parameters<typeof createAppUpdates>[0];
export type AppUpdateOptions = Partial<
  Pick<
    UpdatesOptions,
    | "turnPauseMs"
    | "settleMs"
    | "catchUpPauseMs"
    | "retryAfterMs"
    | "loadPackage"
  >
>;

export function assembleAppUpdates(
  db: CoreDatabase,
  options: {
    dataDir: string;
    packagesDir?: string;
    manager: AppUpdateManager & Parameters<typeof updateRoom>[0]["manager"];
    activity: Activity;
    log: (message: string) => void;
    now?: () => Date;
    appUpdates?: AppUpdateOptions;
    onProgress: UpdatesOptions["onProgress"];
  },
) {
  const { dataDir, manager, activity, log, now } = options;
  const appVersions = createAppVersions(db, { now });
  const appSettingsStore = createAppSettings(db, { now });
  // A version staged in its folder, as the core reads any app that runs apart.
  const loadStagedPackage = (appId: string, folder: string) =>
    loadApartPackage(options.packagesDir ?? "/packages", appId, folder);
  const loadPackage = options.appUpdates?.loadPackage ?? loadStagedPackage;
  const appUpdates = createAppUpdates({
    db,
    dataDir,
    versions: appVersions,
    settings: appSettingsStore,
    manager,
    activity,
    log,
    now: () => now?.() ?? new Date(),
    ...options.appUpdates,
    loadPackage,
    holds: (pkg) => waitingUpdates.holds(pkg),
    onProgress: options.onProgress,
  });
  const grantsStore = createAppGrants(db, { now });
  const appsOff = createAppsOff(db, { now });
  // An update that needs what nobody has allowed waits for someone to.
  const waitingUpdates = createWaitingUpdates({
    db,
    versions: appVersions,
    grants: grantsStore,
    loadPackage,
    off: appsOff,
    room: updateRoom({ manager, grants: grantsStore, log }),
    log,
    now,
  });
  return {
    appVersions,
    appSettingsStore,
    loadStagedPackage,
    appUpdates,
    grantsStore,
    appsOff,
    waitingUpdates,
  };
}
