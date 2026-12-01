import { eq } from "drizzle-orm";

import type { CoreDatabase } from "../database.js";
import type { ManagerClient } from "../manager.js";
import { appUpdates } from "./schema.js";
import type { AppUpdateRow } from "./updates.js";

export function createUpdateRecovery(options: {
  db: CoreDatabase;
  manager: Pick<
    ManagerClient,
    "appUpdates" | "commitAppUpdate" | "undoAppUpdate"
  >;
  rowOf: (appId: string) => AppUpdateRow | undefined;
  mark: (appId: string, change: Partial<AppUpdateRow>) => void;
  lastCommit: (appId: string) => string | null | undefined;
  pauseMs: number;
  log: (message: string) => void;
}) {
  const { db, manager, rowOf, mark, pauseMs, log } = options;
  const turns = new Map<string, string>();
  let isClosed = false;
  let catchingUp: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let recovered: Promise<void> | undefined;

  async function cancel(row: AppUpdateRow) {
    const before = rowOf(row.appId);
    if (before?.id !== row.id) return;
    if (before.status !== "canceling") mark(row.appId, { status: "canceling" });
    await manager.undoAppUpdate(row.appId, row.id);
    if (isClosed) return;
    const current = rowOf(row.appId);
    if (current?.id === row.id && current.status === "canceling")
      mark(row.appId, { status: "waiting" });
  }

  // A missing record may need its data put back. Finish that before any app can
  // reconnect or write, sharing one pass between apps that arrive together.
  function catchUp(recovering = false): Promise<void> {
    if (isClosed) return Promise.resolve();
    if (inFlight)
      return recovering ? inFlight.then(() => catchUp(true)) : inFlight;
    const work = (async () => {
      if (recovering) {
        turns.clear();
        // The manager may already have undone it before the core stopped.
        const canceled = db
          .select()
          .from(appUpdates)
          .where(eq(appUpdates.status, "canceling"))
          .all();
        for (const row of canceled) {
          if (isClosed) return;
          await cancel(row);
        }
      }
      if (isClosed) return;
      const held = await manager.appUpdates();
      for (const [appId, { id, status }] of Object.entries(held)) {
        if (isClosed) return;
        const row = rowOf(appId);
        if (options.lastCommit(appId) === id) {
          await manager.commitAppUpdate(appId, id);
        } else if (row?.id !== id) {
          log(`apps: ${appId} has no record of update ${id}, so it's undone`);
          await manager.undoAppUpdate(appId, id);
        } else if (row.status === "undone") {
          // A first move that didn't work has only this left to do.
          await manager.undoAppUpdate(appId, id);
        } else if (recovering && row.status === "waiting") {
          if (status === "undoing") await cancel(row);
          else turns.set(appId, id);
        }
      }
    })();
    inFlight = work;
    const settled = () => {
      inFlight = undefined;
    };
    void work.then(settled, settled);
    return work;
  }

  // A missed commit must free the manager's slot without a core restart. This
  // also retries startup recovery while the manager is unavailable.
  function retryCatchUp() {
    if (isClosed) return;
    clearTimeout(catchingUp);
    catchingUp = undefined;
    void catchUp().catch(() => {
      if (isClosed) return;
      clearTimeout(catchingUp);
      catchingUp = setTimeout(retryCatchUp, pauseMs);
      catchingUp.unref();
    });
  }

  return {
    turns,
    cancel,
    retryCatchUp,
    /** Startup recovery, before opening an app's socket. */
    recover() {
      recovered ??= catchUp(true).catch((error: unknown) => {
        recovered = undefined;
        throw error;
      });
      return recovered;
    },
    close() {
      isClosed = true;
      clearTimeout(catchingUp);
    },
  };
}
