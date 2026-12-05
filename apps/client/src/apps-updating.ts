import type {
  AppInfo,
  AppUpdateProgress,
  LiveMessage,
} from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { createContext, useContext } from "react";

import { coreJson } from "./core-fetch";
import { useLiveSnapshot } from "./live-snapshot";

// Apps that update together, as every app does after the system's own
// update: how far they've got, as the core keeps it for the whole home
// (GET /api/apps/updating, then "apps.updating" on the live feed), so every
// screen counts the same, one opened partway through too. Home's Apps tile
// and System's Updates say it; one app updating alone says so on its own
// pages, and the core sends nothing for it.

export type AppsUpdating = {
  apps: readonly AppInfo[];
  at: number;
  total: number;
};

export const AppsUpdatingContext = createContext<AppsUpdating | undefined>(
  undefined,
);
export const useAppsUpdating = () => useContext(AppsUpdatingContext);

export function appsUpdatingOf(
  progress: AppUpdateProgress | null,
  installed: readonly AppInfo[],
): AppsUpdating | undefined {
  if (!progress) return undefined;
  const byId = new Map(installed.map((app) => [app.id, app]));
  return {
    apps: progress.apps
      .map((id) => byId.get(id))
      .filter((app) => app !== undefined),
    at: progress.done + 1,
    total: progress.apps.length,
  };
}

async function readProgress() {
  const { progress } = await coreJson<{ progress: AppUpdateProgress | null }>(
    "/api/apps/updating",
  );
  return progress;
}

const progressFromMessage = (message: LiveMessage) =>
  message.type === "apps.updating" ? message.progress : undefined;

export function useAppUpdateProgress(live: LiveFeed) {
  const {
    value: progress,
    read,
    stop,
  } = useLiveSnapshot(live, null, readProgress, progressFromMessage);
  return { progress, read, stop };
}
