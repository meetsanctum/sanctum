import { registerPermission, type AppInfo } from "@meetsanctum/app-sdk";
import { compare } from "@meetsanctum/app-sdk/words";
import { useSyncExternalStore } from "react";

import { isInUpdate } from "./app-status-words";

// Apps that update together, as every app does after the system's own
// update: how far they have got, which Home's Apps tile and System's Updates
// both say. Home hands up each new list of the home's apps; an app is one of
// them from the first list it's updating in, and done once it no longer is.
// The record ends when none is left, so a client that comes in partway
// counts from the apps it found still to go.

const compareNames = compare("en");

type Record = {
  // Every app updating together, in the order first seen.
  seen: readonly string[];
  // Those done, in the order they finished.
  done: readonly string[];
};

export type AppsUpdating = {
  /** The apps in the order they take their turns: done, under way, then waiting. */
  apps: readonly AppInfo[];
  /** Which of them is under way, counting from 1: "Updating 2 of 7". */
  at: number;
  total: number;
};

let record: Record | undefined;
let shown: AppsUpdating | undefined;
const listeners = new Set<() => void>();

// The apps that bring devices take their turns first, as the core gives them.
const bringsDevices = (app: AppInfo) =>
  app.adds !== undefined ||
  app.requests.some((request) => request.id === registerPermission);

function progressOf(apps: readonly AppInfo[], { seen, done }: Record) {
  const byId = new Map(apps.map((app) => [app.id, app]));
  const known = (id: string) => byId.get(id);
  const finished = done.map(known).filter((app) => app !== undefined);
  const going = seen
    .filter((id) => !done.includes(id))
    .map(known)
    .filter((app) => app !== undefined);
  const underWay = going.filter((app) => app.state !== "waiting");
  const waiting = going
    .filter((app) => app.state === "waiting")
    .sort(
      (a, b) =>
        Number(bringsDevices(b)) - Number(bringsDevices(a)) ||
        compareNames(a.name, b.name),
    );
  const total = seen.length;
  return {
    apps: [...finished, ...underWay, ...waiting],
    at: Math.min(done.length + 1, total),
    total,
  };
}

/** Takes in the home's apps as they change. */
export function seeApps(apps: readonly AppInfo[]) {
  const updating = apps.filter(isInUpdate).map((app) => app.id);
  let next: Record | undefined;
  if (updating.length > 0) {
    const seen = [...(record?.seen ?? [])];
    for (const id of updating) if (!seen.includes(id)) seen.push(id);
    const done = [...(record?.done ?? [])];
    for (const id of seen) {
      if (!updating.includes(id) && !done.includes(id)) done.push(id);
    }
    next = { seen, done };
  }
  record = next;
  const progress = next && progressOf(apps, next);
  if (JSON.stringify(progress) === JSON.stringify(shown)) return;
  shown = progress;
  for (const listener of listeners) listener();
}

// While two or more update together: one alone says so on its own pages.
const together = (progress: AppsUpdating | undefined) =>
  progress && progress.total > 1 ? progress : undefined;

/** How far apps updating together have got, now. */
export const appsUpdatingNow = () => together(shown);

/** How far apps updating together have got, drawn again as it changes. */
export function useAppsUpdating() {
  return together(
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => shown,
    ),
  );
}

/** For tests: forgets what it saw. */
export function forgetAppsUpdating() {
  record = undefined;
  shown = undefined;
}
