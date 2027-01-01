import { appDatabaseName } from "@meetsanctum/app-sdk/protocol";

import { ManagerRefusal, type ManagerClient } from "../manager.js";
import type { InstalledApp } from "./installed.js";
import type { TurnAnswer } from "./update-turns.js";
import type { AppUpdateRow } from "./updates.js";

const goingBackGivesUpAfterMs = 10 * 60_000;

export function createUpdateStart(options: {
  manager: Pick<ManagerClient, "beginAppUpdate" | "appUpdates">;
  log: (message: string) => void;
  now: () => Date;
  isMove: (row: AppUpdateRow) => boolean;
  isCurrent: (entry: InstalledApp) => boolean;
  statusOf: (row: AppUpdateRow) => AppUpdateRow["status"] | undefined;
  recovered: Map<string, string>;
  cancel: (row: AppUpdateRow) => Promise<void>;
  checkFallback: (appId: string, row: AppUpdateRow) => Promise<void>;
  undoFailed: (entry: InstalledApp, row: AppUpdateRow) => void;
  launch: (entry: InstalledApp, row: AppUpdateRow) => void;
  // The manager keeps no copies, so the new build starts on its data as it is.
  startInPlace: (entry: InstalledApp, row: AppUpdateRow) => void;
}) {
  const { manager, log, isCurrent, isMove, recovered } = options;
  const toldWaits = new Set<string>();
  // A request may take the slot even if the answer or the core's write fails.
  const held = new Set<string>();
  const granted = new Set<string>();

  function forget(row: AppUpdateRow) {
    held.delete(row.id);
    granted.delete(row.id);
    toldWaits.delete(row.id);
    if (recovered.get(row.appId) === row.id) recovered.delete(row.appId);
  }

  async function cancel(
    entry: InstalledApp,
    row: AppUpdateRow,
  ): Promise<TurnAnswer> {
    await options.cancel(row);
    forget(row);
    return entry.off ? "left" : "waits";
  }

  return async function start(
    appId: string,
    entry: InstalledApp,
    row: AppUpdateRow,
  ): Promise<TurnAnswer> {
    if (!isCurrent(entry)) return "left";
    const status = options.statusOf(row);
    if (status === "canceling") return cancel(entry, row);
    if (status !== "waiting") return "left";
    if (entry.off) {
      return held.has(row.id) || recovered.get(appId) === row.id
        ? cancel(entry, row)
        : "left";
    }

    try {
      if (!granted.has(row.id)) await options.checkFallback(appId, row);
      if (!isCurrent(entry) || options.statusOf(row) !== "waiting")
        return "left";
      if (entry.off) {
        return held.has(row.id) || recovered.get(appId) === row.id
          ? cancel(entry, row)
          : "left";
      }
      held.add(row.id);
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
      const refusal = error instanceof ManagerRefusal ? error : undefined;
      if (refusal?.code === "no_copies" && !row.restores && !isMove(row)) {
        forget(row);
        options.startInPlace(entry, row);
        return "began";
      }
      if (!toldWaits.has(row.id)) {
        toldWaits.add(row.id);
        log(`apps: ${appId} waits for its update (${String(error)})`);
      }
      // A refusal or a lost reply can arrive after the manager took the slot.
      const entryHeld = (await manager.appUpdates())[appId];
      const ownsSlot = entryHeld?.id === row.id;
      if (!ownsSlot) {
        held.delete(row.id);
        granted.delete(row.id);
        if (recovered.get(appId) === row.id) recovered.delete(appId);
      }
      if (ownsSlot && (entry.off || entryHeld.status === "undoing")) {
        return cancel(entry, row);
      }
      if (
        row.restores &&
        ((refusal && refusal.status !== 409) ||
          options.now().getTime() - row.startedAt.getTime() >=
            goingBackGivesUpAfterMs)
      ) {
        forget(row);
        log(`apps: ${appId} can't go on (${String(error)})`);
        options.undoFailed(entry, row);
        return "left";
      }
      if (ownsSlot) return "waits";
      if (entry.off) return "left";
      // A different app with a recovered update may still be opening its socket.
      return refusal?.code === "update_slot_busy" && recovered.size === 0
        ? "waits"
        : "defer";
    }
    if (!isCurrent(entry) || options.statusOf(row) !== "waiting") {
      forget(row);
      return "left";
    }
    if (entry.off) return cancel(entry, row);
    options.launch(entry, row);
    forget(row);
    return "began";
  };
}
