import type { NotificationBarUpdating } from "@meetsanctum/app-sdk";

import type { UpdateInfo } from "../system/updates.js";

// Sanctum's update on the notification bar. The manager carries it out; the
// core asks it how far the update has come while one runs, from when
// someone starts one or from the core's own start, which may be the new
// version's or, after a rollback, the one before's.
//
// It shows while the update downloads and backs up, and while the version
// before returns. While the core restarts there is no core to show it. Once
// it worked it says so for 4 seconds after every app has started; once it
// didn't, it says so until someone has seen it in Updates, and no longer
// than the core runs.

export type UpdateReport = {
  update: Pick<UpdateInfo, "id" | "step" | "outcome" | "finishedAt"> | null;
  download: number | null;
};

/** How long the bar says the update is done, once every app has started. */
const updatedStaysMs = 4_000;
/** How often the core asks while the update downloads, which moves most. */
const downloadPollMs = 1_000;
/** How often it asks at other steps. */
const pollMs = 2_000;
/** How long it waits after the manager didn't answer. */
const retryMs = 5_000;
/**
 * How long before the core's start an update may have finished for the bar
 * to show it: the manager may finish before the core asks for its report.
 */
const recentMs = 2 * 60_000;

export function createUpdateItem(options: {
  status: () => Promise<UpdateReport>;
  changed: () => void;
  now: () => number;
}) {
  let startedAt: number | undefined;
  let retryFrom: number | undefined;
  // The update this core followed while it ran, or one that finished just
  // before it started.
  let followed: string | undefined;
  let report: UpdateReport = { update: null, download: null };
  let seen: string | undefined;
  let updatedAt: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking = false;
  let again = false;
  let isClosed = false;

  function schedule(ms: number) {
    clearTimeout(timer);
    timer = isClosed ? undefined : setTimeout(() => void ask(), ms);
  }

  async function ask() {
    if (isClosed) return;
    if (asking) {
      again = true;
      return;
    }
    asking = true;
    let next: number | undefined;
    try {
      take(await options.status());
      const { update } = report;
      if (update && update.step !== "done") {
        next = update.step === "download" ? downloadPollMs : pollMs;
      }
    } catch {
      // The manager may be busy or restarting: ask again while an update
      // runs, and for a while after the core or an accepted update starts.
      // The core may return while the manager still finishes a rollback.
      const isEarly = options.now() - (retryFrom ?? 0) < recentMs;
      next = isRunning() || isEarly ? retryMs : undefined;
    } finally {
      asking = false;
    }
    if (again) {
      again = false;
      next = 0;
    }
    if (next !== undefined) schedule(next);
  }

  function isRunning() {
    return report.update !== null && report.update.step !== "done";
  }

  function take(next: UpdateReport) {
    const { update } = next;
    if (update) {
      if (update.step !== "done") {
        followed = update.id;
      } else if (
        followed !== update.id &&
        (failed(update) || update.outcome === "updated")
      ) {
        const finishedAt = update.finishedAt
          ? Date.parse(update.finishedAt)
          : NaN;
        if (finishedAt >= (startedAt ?? options.now()) - recentMs) {
          followed = update.id;
        }
      }
    }
    const download = update?.step === "download" ? next.download : null;
    if (
      JSON.stringify({ update, download }) ===
      JSON.stringify({ update: report.update, download: report.download })
    ) {
      return;
    }
    report = { update, download };
    options.changed();
  }

  return {
    /** Asks the manager once, and on while an update runs. */
    start() {
      if (startedAt !== undefined || isClosed) return;
      startedAt = options.now();
      retryFrom = startedAt;
      void ask();
    },

    /** Someone started an update. */
    started() {
      if (startedAt === undefined || isClosed) return;
      retryFrom = options.now();
      void ask();
    },

    /** Someone opened Updates, where a failed update says what happened. */
    seen() {
      const { update } = report;
      if (!update || seen === update.id) return;
      seen = update.id;
      options.changed();
    },

    /**
     * The item, if the update has one now. `appsStarted` says whether the
     * apps have all started since the core did, which "updated" waits for.
     */
    item(
      at: number,
      appsStarted: boolean,
    ): { item?: NotificationBarUpdating; expires?: number } {
      const { update, download } = report;
      if (!update || update.id !== followed) return {};
      const item = (
        step: NotificationBarUpdating["step"],
        share?: number,
      ): NotificationBarUpdating => ({
        kind: "updating",
        id: "update",
        step,
        ...(share === undefined ? {} : { share }),
      });
      switch (update.step) {
        case "download":
          return { item: item("downloading", clamp(download ?? 0)) };
        case "backup":
          return { item: item("backingUp") };
        case "rollback":
          return { item: item("goingBack") };
        case "done":
          break;
        default:
          // The core restarts, then checks and commits the new version, and
          // the manager updates itself: the apps' start says all there is.
          return {};
      }
      if (failed(update)) {
        return seen === update.id ? {} : { item: item("failed") };
      }
      if (update.outcome !== "updated" || !appsStarted) return {};
      updatedAt ??= at;
      const ends = updatedAt + updatedStaysMs;
      return ends <= at ? {} : { item: item("updated"), expires: ends };
    },

    close() {
      isClosed = true;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

export type UpdateItem = ReturnType<typeof createUpdateItem>;

const failed = ({ outcome }: Pick<UpdateInfo, "outcome">) =>
  outcome === "failed" || outcome === "rolled-back";

// Two decimal places: a share that moves by less changes nothing on screen.
const clamp = (share: number) =>
  Math.round(Math.min(1, Math.max(0, share)) * 100) / 100;
