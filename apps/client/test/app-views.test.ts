import type { AppInfo } from "@meetsanctum/app-sdk";
import { mainPage } from "@meetsanctum/ui-sdk";
import { describe, expect, it } from "vitest";

import { appOnShow } from "../src/apps-page";
import {
  appViewsOn,
  openSettingsOf,
  settingsRouteOf,
  showView,
  wayOutOf,
} from "../src/app-views";
import type { Route } from "../src/apps";
import { placePages } from "../src/place-pages";
import { automationsApp, settingsApp } from "../src/system-apps";

const example = { id: "sanctum.example", name: "Example" } as AppInfo;
const apps = [example];
const main: Route = { app: example.id, page: mainPage, params: {} };
const editor: Route = { app: example.id, page: "edit", params: {} };
const settings = settingsRouteOf(example.id);
const overview: Route = { app: settingsApp.id, page: "main", params: {} };
const appsArea: Route = { app: settingsApp.id, page: "apps", params: {} };
const room: Route = { app: placePages, page: "room", params: { id: "k" } };
const automation: Route = { app: automationsApp.id, page: "main", params: {} };

describe("an app's two views", () => {
  it("are its main page and its settings, wherever they were opened", () => {
    expect(appViewsOn([main], apps, true)).toEqual({
      app: example,
      view: "app",
      below: undefined,
    });
    expect(appViewsOn([overview, appsArea, settings], apps, false)).toEqual({
      app: example,
      view: "settings",
      below: appsArea,
    });
    expect(appViewsOn([room, settings], apps, false)?.below).toBe(room);
  });

  it("aren't on a page another of the app's pages opened, another of its pages, or a page it doesn't show", () => {
    expect(appViewsOn([editor, main], apps, true)).toBeUndefined();
    expect(appViewsOn([editor], apps, true)).toBeUndefined();
    expect(appViewsOn([main], apps, false)).toBeUndefined();
    expect(appViewsOn([overview], apps, false)).toBeUndefined();
    expect(
      appViewsOn([settingsRouteOf("sanctum.gone")], apps, false),
    ).toBeUndefined();
  });

  it("switch in place, so going back and forth never piles pages up", () => {
    const fromApps = [overview, appsArea, settings];
    const shown = appViewsOn(fromApps, apps, false)!;
    const app = showView(fromApps, shown, "app");
    expect(app).toEqual([overview, appsArea, main]);
    expect(showView(app, appViewsOn(app, apps, true)!, "settings")).toEqual([
      overview,
      appsArea,
      settingsRouteOf(example.id, main),
    ]);
    expect(showView(fromApps, shown, "settings")).toEqual(fromApps);
  });

  it("return to another of the app's pages its settings were opened over", () => {
    const over = [editor, settings];
    expect(showView(over, appViewsOn(over, apps, false)!, "app")).toEqual([
      editor,
    ]);
  });

  it("restore the main page's parameters when settings replace it", () => {
    const appPage = { ...main, params: { step: "try" } };
    const routes = [overview, appsArea, appPage];
    const fromSwitch = showView(
      routes,
      appViewsOn(routes, apps, true)!,
      "settings",
    );
    const fromPage = openSettingsOf(routes, example.id);
    for (const over of [fromSwitch, fromPage]) {
      expect(over).toHaveLength(routes.length);
      expect(showView(over, appViewsOn(over, apps, false)!, "app").at(-1)).toBe(
        appPage,
      );
    }
  });

  it("open settings in place of the main view, and over any other page", () => {
    expect(openSettingsOf([main], example.id)).toEqual([
      settingsRouteOf(example.id, main),
    ]);
    expect(openSettingsOf([room], example.id)).toEqual([room, settings]);
    expect(openSettingsOf([editor], example.id)).toEqual([editor, settings]);
  });

  it("return to the main page that an editor opened", () => {
    const routes = [editor, main];
    const over = openSettingsOf(routes, example.id);
    expect(over).toEqual([editor, main, settings]);
    expect(showView(over, appViewsOn(over, apps, false)!, "app")).toEqual(
      routes,
    );
  });

  it("leave by Back to Settings, Done to anywhere else, and nothing from the sidebar", () => {
    const wayOut = (routes: Route[], isAppPage: boolean) =>
      wayOutOf(appViewsOn(routes, apps, isAppPage)!);
    expect(wayOut([overview, appsArea, settings], false)).toBe("back");
    expect(wayOut([overview, appsArea, main], true)).toBe("back");
    expect(wayOut([room, settings], false)).toBe("done");
    expect(wayOut([automation, settings], false)).toBe("done");
    expect(wayOut([settings], false)).toBeUndefined();
    expect(wayOut([main], true)).toBeUndefined();
    expect(wayOut([editor, settings], false)).toBeUndefined();
  });

  it("mark the app in the sidebar on both", () => {
    expect(appOnShow([main])).toBe(example.id);
    expect(appOnShow([overview, appsArea, settings])).toBe(example.id);
    expect(appOnShow([overview, appsArea])).toBe(settingsApp.id);
  });
});
