import { appDatabaseName } from "@meetsanctum/app-sdk/protocol";

import { ManagerRefusal, type ManagerClient } from "../manager.js";
import type { InstalledApp } from "./installed.js";
import type { TurnAnswer } from "./update-turns.js";
import type { AppUpdateRow } from "./updates.js";

const goingBackGivesUpAfterMs = 10 * 60_000;

export function createUpdateStart(options: {
  manager: Pick<
    ManagerClient,
    "beginAppUpdate" | "undoAppUpdate" | "appUpdates"
  >;
  log: (message: string) => void;
  now: () => Date;
  isMove: (row: AppUpdateRow) => boolean;
  isCurrent: (entry: InstalledApp) => boolean;
  isQueued: (row: AppUpdateRow) => boolean;
  checkFallback: (appId: string, row: AppUpdateRow) => Promise<void>;
  undoFailed: (entry: InstalledApp, row: AppUpdateRow) => void;
  launch: (entry: InstalledApp, row: AppUpdateRow) => void;
}) {
  const { manager, log, isCurrent, isMove } = options;
  const toldWaits = new Set<string>();
  // Keep the grant if recording it fails so turning the app off can still
  // release the slot. No launch happens until the record is durable.
  const granted = new Set<string>();

  return async function start(
    appId: string,
    entry: InstalledApp,
    row: AppUpdateRow,
  ): Promise<TurnAnswer> {
    if (!isCurrent(entry) || !options.isQueued(row)) return "left";
    if (!entry.off) {
      try {
        if (!granted.has(row.id)) await options.checkFallback(appId, row);
        if (!isCurrent(entry)) return "left";
        if (entry.off) return "left";
        await manager.beginAppUpdate(appId, {
          id: row.id,
          from: {
            version: row.fromVersion,
            ...(isMove(row) ? {} : { folder: row.fromFolder }),
          },
          to: { version: row.toVersion, folder: row.toFolder },
          file: appDatabaseName,
          ...(row.restores ? { restores: row.restores } : {}),
          ...(isMove(row)
            ? { moves: `${appId}.db`, dataMb: entry.manifest.runtime.data }
            : {}),
        });
        granted.add(row.id);
      } catch (error) {
        if (!isCurrent(entry)) return "left";
        const refused = error instanceof ManagerRefusal;
        if (
          row.restores &&
          ((refused && error.status !== 409) ||
            options.now().getTime() - row.startedAt.getTime() >=
              goingBackGivesUpAfterMs)
        ) {
          toldWaits.delete(row.id);
          log(`apps: ${appId} can't go on (${String(error)})`);
          options.undoFailed(entry, row);
          return "left";
        }
        if (!toldWaits.has(row.id)) {
          toldWaits.add(row.id);
          log(`apps: ${appId} waits for its update (${String(error)})`);
        }
        if (refused && error.status === 409)
          return entry.off ? "left" : "waits";
        // The request can fail after the manager took the slot. Keep this
        // turn until the manager confirms the failure left no copy in use.
        const held = await manager.appUpdates();
        if (held[appId]?.id === row.id) {
          if (!entry.off) return "waits";
          granted.add(row.id);
        } else {
          granted.delete(row.id);
          return entry.off ? "left" : "defer";
        }
      }
    }
    if (!isCurrent(entry)) {
      granted.delete(row.id);
      return "left";
    }
    if (entry.off) {
      if (granted.has(row.id)) await manager.undoAppUpdate(appId, row.id);
      granted.delete(row.id);
      toldWaits.delete(row.id);
      return "left";
    }
    options.launch(entry, row);
    granted.delete(row.id);
    toldWaits.delete(row.id);
    return "began";
  };
}
