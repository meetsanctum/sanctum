import type { AppInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compare } from "@meetsanctum/app-sdk/words";

import { CoreError, coreJson } from "./core-fetch";

const compareNames = compare("en");

// The apps the home has installed, as the core lists them (GET /api/apps).
// After an update the core serves before it has installed its apps, and
// refuses the list until it has: what was listed stays meanwhile, since the
// home still has those apps, each starting, as the core starts them, rather
// than running as it was, and the core is asked again soon.

// How soon the core is asked again while it can't say.
const waitingEveryMs = 2_000;

export type InstalledAppsStatus = "loading" | "loaded" | "failed";

// What a listed app shows until the core reports its state: one off or
// paused stays so, and any other starts again, as it does when the core
// starts, quietly, or after an update, as restarting after it.
function starting(app: AppInfo, afterUpdate: boolean): AppInfo {
  if (app.state === "off" || app.state === "paused") return app;
  return {
    ...app,
    state: "starting",
    run: {
      since: app.run?.since ?? new Date(0).toISOString(),
      isFirstStart: true,
      ...(afterUpdate && {
        update: { stage: "updating", from: app.version, to: app.version },
      }),
    },
  };
}

export function useInstalledApps(live: LiveFeed) {
  const [installed, setInstalled] = useState<AppInfo[]>([]);
  const [status, setStatus] = useState<InstalledAppsStatus>("loading");
  // The core couldn't say at the last read.
  const [waiting, setWaiting] = useState<{
    afterUpdate: boolean;
    fresh: ReadonlySet<string>;
  }>();
  const markFresh = useCallback((id: string) => {
    setWaiting((current) =>
      current && !current.fresh.has(id)
        ? { ...current, fresh: new Set([...current.fresh, id]) }
        : current,
    );
  }, []);
  const readId = useRef(0);
  const again = useRef<number>(undefined);
  // Grant changes answered while a read is under way.
  const changedApps = useRef(new Map<string, AppInfo>());
  // Whether the list is the home's, from a read that succeeded: until then
  // an app announced as it installs is one of many still to come.
  const hasRead = useRef(false);
  // Apps removed while a read was under way.
  const gone = useRef(new Set<string>());

  /** Reads the list. Any other failure leaves it for the next read. */
  const read = useCallback(async function read(): Promise<void> {
    const id = ++readId.current;
    window.clearTimeout(again.current);
    changedApps.current.clear();
    gone.current.clear();
    let next: AppInfo[];
    try {
      next = await coreJson<AppInfo[]>("/api/apps");
    } catch (error) {
      if (id !== readId.current) return;
      if (error instanceof CoreError && error.status === 503) {
        const afterUpdate =
          error.code === "update_pending" ||
          (error.body as { afterUpdate?: unknown } | null)?.afterUpdate ===
            true;
        const fresh = new Set(changedApps.current.keys());
        setWaiting((current) =>
          !current
            ? { afterUpdate, fresh }
            : afterUpdate && !current.afterUpdate
              ? { ...current, afterUpdate }
              : current,
        );
        if (!hasRead.current) setStatus("loading");
        again.current = window.setTimeout(() => void read(), waitingEveryMs);
      } else {
        setWaiting(undefined);
        if (!hasRead.current) setStatus("failed");
      }
      return;
    }
    if (id !== readId.current) return;
    hasRead.current = true;
    setWaiting(undefined);
    // Keep changes and additions received during this read, including when
    // it is the first read. The same list keeps the apps' clients, so their
    // pages do not reload.
    const byId = new Map(
      next
        .filter((app) => !gone.current.has(app.id))
        .map((app) => [app.id, app]),
    );
    for (const [appId, app] of changedApps.current) byId.set(appId, app);
    const list = [...byId.values()].sort((a, b) =>
      compareNames(a.name, b.name),
    );
    setInstalled((current) =>
      JSON.stringify(current) === JSON.stringify(list) ? current : list,
    );
    setStatus("loaded");
  }, []);

  /** Drops a read under way and asks no more until the next `read`. */
  const stop = useCallback(() => {
    readId.current += 1;
    window.clearTimeout(again.current);
  }, []);

  // An app as the core answered a change of its permissions, or as a live
  // message has it, which the shell takes at once for everything that
  // shows it.
  const appChanged = useCallback(
    (changed: AppInfo) => {
      // A read started before this answer must keep these newer grants.
      changedApps.current.set(changed.id, changed);
      markFresh(changed.id);
      gone.current.delete(changed.id);
      // One that's new, as when someone added it, joins the list in its
      // place by name.
      setInstalled((current) =>
        current.some((each) => each.id === changed.id) || !hasRead.current
          ? current.map((each) => (each.id === changed.id ? changed : each))
          : [...current, changed].sort((a, b) => compareNames(a.name, b.name)),
      );
    },
    [markFresh],
  );
  // An app as the core answered adding it. A live message may have brought
  // it first, and that is as new or newer, as when its first start returned
  // before the answer: then it stays as the message had it.
  const appAdded = useCallback(
    (added: AppInfo) => {
      if (!changedApps.current.has(added.id)) {
        changedApps.current.set(added.id, added);
      }
      gone.current.delete(added.id);
      markFresh(added.id);
      setInstalled((current) =>
        current.some((each) => each.id === added.id)
          ? current
          : [...current, added].sort((a, b) => compareNames(a.name, b.name)),
      );
    },
    [markFresh],
  );
  // Someone removed an app, here or on another client: it leaves the list
  // at once, and a read under way doesn't bring it back.
  const appRemoved = useCallback((appId: string) => {
    changedApps.current.delete(appId);
    gone.current.add(appId);
    setInstalled((current) => current.filter((each) => each.id !== appId));
  }, []);
  // A change made on another client reaches this one at once, so the
  // app's pages get a client with what it holds now.
  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type === "app") appChanged(message.app);
          if (message.type === "app.removed") appRemoved(message.app);
        },
      }),
    [live, appChanged, appRemoved],
  );

  const shown = useMemo(
    () =>
      waiting
        ? installed.map((app) =>
            waiting.fresh.has(app.id)
              ? app
              : starting(app, waiting.afterUpdate),
          )
        : installed,
    [installed, waiting],
  );
  return {
    installed: shown,
    status,
    isWaiting: waiting !== undefined,
    read,
    stop,
    appChanged,
    appAdded,
  };
}
