import { assistantAppId } from "@meetsanctum/app-sdk";

import type { CoreDatabase } from "../database.js";
import type { createLiveUpdates } from "../live-updates.js";
import type { NotificationBar } from "../notification-bar/notification-bar.js";
import type { Workflows } from "../workflows/workflows.js";
import type { JobCalls, KeptWorkflowCalls } from "./app-work.js";
import { createAppCommits } from "./commits.js";
import { createRequestHistory } from "./request-history.js";
import { createAppHost } from "./host.js";
import { createNet } from "./net.js";
import { publicInternet } from "./public-internet.js";
import { createAppSecrets } from "./secrets.js";
import type { AppVersions } from "./versions.js";

type HostOptions = Parameters<typeof createAppHost>[0];

// Builds the app host's own services and hands app state changes to the
// modules that follow them.
export function assembleAppHost(
  db: CoreDatabase,
  options: Omit<
    HostOptions,
    | "commits"
    | "jobs"
    | "net"
    | "onApp"
    | "onRemoved"
    | "onRequest"
    | "onSettings"
    | "requestHistory"
    | "secrets"
    | "versions"
    | "workflows"
  > & {
    dataDir: string;
    versions: AppVersions;
    fetch?: typeof fetch;
    live: Pick<
      ReturnType<typeof createLiveUpdates>,
      "app" | "settings" | "request"
    >;
    notificationBar: Pick<NotificationBar, "appChanged">;
    workflows: () => Pick<Workflows, "jobs" | "kept" | "forApps">;
    assistantChanged: () => void;
    driverRunsChanged: () => void;
  },
) {
  const {
    dataDir,
    fetch: fetchForApps,
    live,
    notificationBar,
    workflows: homeWorkflows,
    assistantChanged,
    driverRunsChanged,
    ...host
  } = options;
  const { versions, updates, entities, log, now } = host;
  const jobs: JobCalls = {
    schedule: (app, job) => homeWorkflows().jobs.schedule(app, job),
    cancel: (app, key) => homeWorkflows().jobs.cancel(app, key),
    list: (app) => homeWorkflows().jobs.list(app),
  };
  const workflows: KeptWorkflowCalls = {
    put: (app, workflow) => homeWorkflows().kept.put(app, workflow),
    remove: (app, key) => homeWorkflows().kept.remove(app, key),
    sweep: (app, claimed) => homeWorkflows().kept.sweep(app, claimed),
    list: (app) => homeWorkflows().kept.list(app),
  };
  const runsChanged = () => {
    driverRunsChanged();
    notificationBar.appChanged();
  };
  return createAppHost({
    ...host,
    requestHistory: createRequestHistory(db),
    jobs,
    workflows,
    secrets: createAppSecrets(db, { dataDir, log, now }),
    commits: createAppCommits({
      db,
      versions,
      updates,
      entities,
      jobs,
      workflows,
    }),
    net: createNet(fetchForApps ?? publicInternet()),
    onSettings: live.settings,
    onRequest: live.request,
    onApp(inLanguage) {
      live.app(inLanguage);
      const app = inLanguage("en");
      // Its first successful start also restores workflows after a restart
      // interrupted adding it back.
      if (app.state === "running") homeWorkflows().forApps.added(app.id);
      if (app.id === assistantAppId) assistantChanged();
      runsChanged();
    },
    onRemoved: runsChanged,
  });
}
