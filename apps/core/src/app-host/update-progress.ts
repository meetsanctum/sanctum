import type { AppInfo, AppUpdateProgress } from "@meetsanctum/app-sdk";

// The batch belongs to the home. A screen that opens during an update sees
// the same completed apps and remaining turns as one that was already open.
export function createAppUpdateProgress(
  queueOrder: () => readonly string[],
  publish?: (progress: AppUpdateProgress | null) => void,
) {
  const pending = new Set<string>();
  const done = new Set<string>();
  let snapshot: AppUpdateProgress | null = null;
  let published = "null";
  let scheduled = false;

  function collect(): AppUpdateProgress | null {
    if (pending.size === 0 || pending.size + done.size < 2) return null;
    const queued = new Set(queueOrder().filter((id) => pending.has(id)));
    return {
      apps: [
        ...done,
        ...[...pending].filter((id) => !queued.has(id)),
        ...queued,
      ],
      done: done.size,
    };
  }

  function changed() {
    if (scheduled) return;
    scheduled = true;
    // An app can announce a wait before it joins the queue in the same step.
    queueMicrotask(() => {
      scheduled = false;
      const progress = collect();
      const key = JSON.stringify(progress);
      if (key === published) return;
      snapshot = progress;
      published = key;
      publish?.(progress);
    });
  }

  function finish(id: string) {
    if (!pending.delete(id)) return;
    if (pending.size > 0) done.add(id);
    else done.clear();
    changed();
  }

  return {
    current: () => snapshot,
    changed,
    see({ id, state, run }: AppInfo) {
      const stage = run?.update?.stage;
      const active =
        state === "starting" || state === "waiting" || state === "restarting";
      if (active && stage === "updating") {
        if (pending.has(id)) return;
        done.delete(id);
        pending.add(id);
        changed();
      } else if (stage !== "goingBack" || !active) {
        finish(id);
      }
    },
    remove(id: string) {
      finish(id);
    },
  };
}
