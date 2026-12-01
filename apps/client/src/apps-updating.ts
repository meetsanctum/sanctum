import type { AppInfo, AppUpdateProgress } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { coreJson } from "./core-fetch";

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

export function useAppUpdateProgress(live: LiveFeed) {
  const [progress, setProgress] = useState<AppUpdateProgress | null>(null);
  const revision = useRef(0);

  const stop = useCallback(() => {
    revision.current += 1;
  }, []);

  const read = useCallback(async () => {
    const id = ++revision.current;
    try {
      const result = await coreJson<{ progress: AppUpdateProgress | null }>(
        "/api/apps/updating",
      );
      if (id === revision.current) setProgress(result.progress);
    } catch {
      // The live feed or the next read brings the current progress.
    }
  }, []);

  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type !== "apps.updating") return;
          stop();
          setProgress(message.progress);
        },
      }),
    [live, stop],
  );

  return { progress, read, stop };
}
