import type { AppInfo } from "@meetsanctum/app-sdk";
import { mainPage } from "@meetsanctum/ui-sdk";

import type { Route } from "./apps";
import { appSettingsPage, settingsApp } from "./system-apps";

// An app and its settings are one place with two views, switched in the top
// bar: its main page, the shell's default one included, and its settings.
// Choosing a view changes the page in place, so going back and forth never
// piles pages up. The way out belongs to what is under the two views and
// stays as they switch: Back to a page of Settings, Done over anything
// else, and none where the sidebar or Apps opened the app.

export type AppView = "app" | "settings";

export type AppViews = {
  app: AppInfo;
  view: AppView;
  /** What is under the two views, if anything. */
  below: Route | undefined;
};

/** The route of an app's settings. */
export const settingsRouteOf = (app: string, appView?: Route): Route => ({
  app: settingsApp.id,
  page: appSettingsPage,
  params: { id: app },
  ...(appView && { appView }),
});

function mainAppRoute(routes: readonly Route[], app: string) {
  const route = routes.at(-1);
  return route?.app === app &&
    route.page === mainPage &&
    routes.at(-2)?.app !== app
    ? route
    : undefined;
}

/**
 * The app whose two views are on show, and which: its settings, or its
 * main page where it is one of the app's pages (`isAppPage`) that another
 * of its pages didn't open, such as an editor, which has its own way out.
 */
export function appViewsOn(
  routes: readonly Route[],
  apps: readonly AppInfo[],
  isAppPage: boolean,
): AppViews | undefined {
  const route = routes.at(-1);
  const below = routes.at(-2);
  if (!route) return undefined;
  if (route.app === settingsApp.id && route.page === appSettingsPage) {
    const app = apps.find((each) => each.id === route.params.id);
    return app && { app, view: "settings", below };
  }
  if (!isAppPage || !mainAppRoute(routes, route.app)) {
    return undefined;
  }
  const app = apps.find((each) => each.id === route.app);
  return app && { app, view: "app", below };
}

/** The routes with the other view on show in place of this one. */
export function showView(
  routes: readonly Route[],
  views: AppViews,
  view: AppView,
): Route[] {
  if (view === views.view) return [...routes];
  if (view === "settings") return openSettingsOf(routes, views.app.id);
  const under = routes.slice(0, -1);
  // Settings opened over another of the app's pages return to it.
  if (views.below?.app === views.app.id) return under;
  const appView = routes.at(-1)?.appView;
  return [
    ...under,
    appView ?? { app: views.app.id, page: mainPage, params: {} },
  ];
}

/**
 * An app's settings replace its main view, or sit over the page that
 * opened them when it has its own way out.
 */
export function openSettingsOf(routes: readonly Route[], app: string): Route[] {
  const appView = mainAppRoute(routes, app);
  return [
    ...(appView ? routes.slice(0, -1) : routes),
    settingsRouteOf(app, appView),
  ];
}

/**
 * The way out of the two views: Back to the page of Settings under them,
 * Done to any other page, and none over nothing or over another of the
 * app's own pages, which its own view returns to.
 */
export function wayOutOf(views: AppViews): "back" | "done" | undefined {
  const { below } = views;
  if (!below || below.app === views.app.id) return undefined;
  return below.app === settingsApp.id ? "back" : "done";
}
