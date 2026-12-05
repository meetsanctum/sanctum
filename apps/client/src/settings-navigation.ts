import type { AppInfo } from "@meetsanctum/app-sdk";
import { useLanguage } from "@meetsanctum/ui-sdk";
import { useCallback, useState } from "react";

import type { Route } from "./apps";
import type { SetupTarget } from "./setup-guide";
import {
  appSettingsPage,
  devicesSettingsPage,
  householdSettingsPage,
  modelsSettingsPage,
  peopleSettingsPage,
  personSettingsPage,
  settingsApp,
  settingsPageTitle,
  setupPage,
  systemSettingsPage,
} from "./system-apps";

const overview: Route = { app: settingsApp.id, page: "main", params: {} };

export function isSettingsRouteAvailable(
  route: Route,
  apps: readonly AppInfo[],
) {
  return (
    route.page !== appSettingsPage ||
    apps.some((app) => app.id === route.params.id)
  );
}

export function useSettingsNavigation(
  routes: readonly Route[],
  show: (routes: Route[]) => void,
  apps: readonly AppInfo[],
) {
  const language = useLanguage();
  const [setupStep, setSetupStep] = useState<SetupTarget>();
  const onStarted = useCallback(() => setSetupStep(undefined), []);
  const route = routes.at(-1);
  const parent = routes.at(-2);

  // Settings opens on its first page each time, like every app: what was
  // open in it before is not kept for the next visit.
  function openSettings() {
    setSetupStep(undefined);
    show([overview]);
  }

  // A person's page, under People, as if opened from there.
  function openPerson(id: string) {
    setSetupStep(undefined);
    show([
      overview,
      { app: settingsApp.id, page: peopleSettingsPage, params: {} },
      { app: settingsApp.id, page: personSettingsPage, params: { id } },
    ]);
  }

  function openUpdates() {
    setSetupStep(undefined);
    show([
      overview,
      {
        app: settingsApp.id,
        page: systemSettingsPage,
        params: { card: "updates" },
      },
    ]);
  }

  function openSetup(step: SetupTarget) {
    setSetupStep(step);
    show([
      overview,
      { app: settingsApp.id, page: setupPage[step], params: {} },
    ]);
  }

  const backTo =
    parent?.app === settingsApp.id
      ? settingsPageTitle(language, parent.page, parent.params, apps)
      : route?.app === settingsApp.id &&
          (route.page === devicesSettingsPage ||
            route.page === householdSettingsPage ||
            route.page === modelsSettingsPage)
        ? (route.params.from ??
          apps.find((app) => app.id === parent?.app)?.name)
        : undefined;

  return {
    openSettings,
    openUpdates,
    openPerson,
    openSetup,
    backTo,
    start:
      setupStep && route?.page === setupPage[setupStep] ? setupStep : undefined,
    onStarted,
  };
}
