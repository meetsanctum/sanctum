import type { AppInfo, ManifestInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { coreJson } from "./core-fetch";

// The core gives the manifest in the same language as its live app list.
// A changed build or language supersedes any read still under way.
export function useAppManifest(app: AppInfo, live: LiveFeed) {
  const { id, version, build, language = "en" } = app;
  const [manifest, setManifest] = useState<ManifestInfo>();
  useEffect(() => {
    let isCurrent = true;
    let needsManifest = true;
    const load = () => {
      if (!needsManifest) return;
      needsManifest = false;
      void coreJson<ManifestInfo>(
        `/api/apps/${encodeURIComponent(id)}/manifest`,
      )
        .then((next) => {
          if (isCurrent) setManifest(next);
        })
        .catch(() => {
          needsManifest = true;
        });
    };
    load();
    const unsubscribe = live.subscribe({ refresh: load });
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, [id, version, build, language, live]);
  return manifest;
}
