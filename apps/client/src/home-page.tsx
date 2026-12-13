import type {
  AppInfo,
  AppUpdateProgress,
  DashboardInfo,
} from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import {
  Button,
  mainPage,
  Problem,
  useWords,
  type createLiveFeed,
  type PageParams,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { Component, Suspense, useEffect, useMemo, type ReactNode } from "react";

import { AppNotice, WhileNotRunning } from "./app-state";
import type { HostedApp, Route } from "./apps";
import { AppsPage, appsPage, pinningPage, type ListedApp } from "./apps-page";
import { AppsUpdatingContext, appsUpdatingOf } from "./apps-updating";
import { DefaultAppPage } from "./default-app-page";
import type { CoreStatus } from "./core-status";
import { dashboardBackground, type OnHome } from "./dashboards";
import { EditHome } from "./edit-home";
import { AppFrame } from "./frames/app-frame";
import { KeptAppPages } from "./frames/kept-app-pages";
import { pageKey } from "./frames/kept-pages";
import { HomeAppsStatus } from "./home-apps-status";
import { HomeRooms } from "./home-dashboard";
import { useHomeDevices } from "./home-devices";
import { homeWords } from "./home-words";
import { HomeWidgets, type ShownCard } from "./home-widgets";
import type { InstalledAppsStatus } from "./installed-apps";
import { lazyPage } from "./lazy-page";
import type { OpenDevice } from "./open-device";
import { HomeStatus } from "./home-status";
import {
  CategoryPage,
  noRoomPage,
  NoRoomPage,
  placePages,
  RoomPage,
} from "./place-pages";
import type { SectionEntities } from "./room-sections";
import type { useSettingsNavigation } from "./settings-navigation";
import { SetupGuide, SetupLeft } from "./setup-guide";
import {
  automationsApp,
  devicesSettingsPage,
  householdSettingsPage,
  maintenanceSettingsPage,
  modelsSettingsPage,
  settingsApp,
  systemSettingsPage,
} from "./system-apps";
import type { SystemStatus } from "./system-status";

// The system apps load the first time one opens, so Home has less to load
// and run, and in idle time once Home has its devices, so opening one need
// not wait for it. A load that fails ahead of time is left to the opening,
// whose boundary says so (SystemPageBoundary).
const { Page: SettingsPage, preload: preloadSettings } = lazyPage(() =>
  import("./settings").then((module) => module.SettingsPage),
);
const { Page: AutomationsPage, preload: preloadAutomations } = lazyPage(() =>
  import("./automations/page").then((module) => module.AutomationsPage),
);

/** Loads Settings and Automations ahead of time, two seconds after `ready`. */
export function usePreloadSystemPages(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const later = setTimeout(() => {
      void preloadSettings().catch(() => undefined);
      void preloadAutomations().catch(() => undefined);
    }, 2_000);
    return () => clearTimeout(later);
  }, [ready]);
}

type HomePageProps = {
  route: Route | undefined;
  routeDepth: number;
  routeApp: HostedApp | undefined;
  apps: readonly HostedApp[];
  isAppPage: boolean;
  isDefaultPage: boolean;
  openedByItsApp: boolean;
  back: () => void;
  opener: (app: string) => (page: string, params?: PageParams) => void;
  setRoutes: (routes: Route[] | ((current: Route[]) => Route[])) => void;
  settingsOf: (app: string) => () => void;
  settings: ReturnType<typeof useSettingsNavigation>;
  listed: ListedApp[];
  appsStatus: InstalledAppsStatus;
  appsWaiting: boolean;
  appsProgress: AppUpdateProgress | null;
  installed: AppInfo[];
  pins: string[] | undefined;
  changePins: (next: string[]) => Promise<unknown>;
  appChanged: (app: AppInfo) => void;
  appAdded: (app: AppInfo) => void;
  live: ReturnType<typeof createLiveFeed>;
  ask: (app: string, permissions: readonly string[]) => Promise<boolean>;
  core: CoreStatus;
  shownStatus: SystemStatus | undefined;
  statusFailed: boolean;
  setUpdateRunning: (running: boolean) => void;
  me: Me | undefined;
  dashboard: DashboardInfo | undefined;
  dashboards: DashboardInfo[] | undefined;
  home: OnHome;
  isEditingHome: boolean;
  showDashboard: (id: string) => void;
  setEditingHome: (editing: boolean) => void;
  openDevice: (tile: Tile) => void;
  openRoomDevice: (tile: Tile) => void;
  /** A device's detail on its Settings, from Settings → Devices. */
  openDeviceSettings: OpenDevice["openSettings"];
  /** A room's line as a list, from its page's top bar. */
  openRoomStatus: (roomId: string) => void;
  openAppDevice: OpenDevice["openFromApp"];
  sectionEntities: SectionEntities;
  widgetCards: ReadonlyMap<string, ShownCard>;
  hostUrl: string;
  deviceMode: "day" | "evening";
  isVeiled: boolean;
};

export function HomePage(props: HomePageProps) {
  const { route, routeDepth, dashboard, isEditingHome } = props;
  const { language, words } = useWords(homeWords);
  const progress = useMemo(
    () => appsUpdatingOf(props.appsProgress, props.installed),
    [props.appsProgress, props.installed],
  );
  return (
    <Suspense fallback={null}>
      {routeDepth === 0 && dashboard && (
        <h1 className="sr-only" lang={isEditingHome ? language : undefined}>
          {isEditingHome ? words.edit(dashboard.name) : dashboard.name}
        </h1>
      )}
      <AppsUpdatingContext.Provider value={progress}>
        {route?.app === appsPage ? (
          <AppsPage
            // Each of its pages starts afresh, even from the other.
            key={route.page}
            pinning={route.page === pinningPage}
            apps={props.listed}
            starting={props.appsWaiting && props.installed.length === 0}
            pins={props.pins}
            onPins={(next) =>
              void props.changePins(next).catch(() => undefined)
            }
            onDonePinning={() =>
              props.setRoutes([{ app: appsPage, page: mainPage, params: {} }])
            }
          />
        ) : (
          <HomePageWithDevices {...props} />
        )}
        {/* Where it keeps its place whatever else the page shows. */}
        <FramedAppPages {...props} />
      </AppsUpdatingContext.Provider>
    </Suspense>
  );
}

function afterAddDevices(route: Route): Route {
  const { add: _, ...params } = route.params;
  return { ...route, params };
}

function HomePageWithDevices({
  route,
  routeDepth,
  routeApp,
  isAppPage,
  isDefaultPage,
  back,
  opener,
  setRoutes,
  settingsOf,
  settings,
  installed,
  appsStatus,
  appChanged,
  appAdded,
  live,
  ask,
  core,
  shownStatus,
  statusFailed,
  setUpdateRunning,
  me,
  dashboards,
  home,
  isEditingHome,
  showDashboard,
  setEditingHome,
  openDevice,
  openRoomDevice,
  openDeviceSettings,
  openRoomStatus,
  sectionEntities,
  widgetCards,
}: HomePageProps) {
  const devices = useHomeDevices();
  const onDashboard = routeDepth === 0;
  const addDevicesRequest =
    route?.app === settingsApp.id &&
    route.page === devicesSettingsPage &&
    route.params.add === "true"
      ? route
      : undefined;
  // Consuming the request keeps the Devices page and its dialog mounted.
  const shownRoute = addDevicesRequest
    ? afterAddDevices(addDevicesRequest)
    : route;
  const routeKey = `${routeDepth}:${JSON.stringify(shownRoute)}`;
  return (
    <>
      {route?.app === automationsApp.id ? (
        <SystemPageBoundary key={routeKey} page="automations">
          <AutomationsPage
            page={route.page}
            params={route.params}
            open={opener(automationsApp.id)}
            back={back}
            apps={installed}
            devices={devices}
            live={live}
            openAppSettings={(app) => settingsOf(app)()}
            openStatus={() => opener(settingsApp.id)(systemSettingsPage)}
            ask={ask}
          />
        </SystemPageBoundary>
      ) : route?.app === settingsApp.id ? (
        <SystemPageBoundary key={routeKey} page="settings">
          <SettingsPage
            onPowerAccepted={(going) => live.publish({ type: "system", going })}
            page={route.page}
            params={route.params}
            open={opener(settingsApp.id)}
            back={back}
            backTo={settings.backTo}
            apps={installed}
            appsStatus={appsStatus}
            onAppChanged={appChanged}
            onAppAdded={appAdded}
            onOpenApp={(appId) =>
              setRoutes((current) =>
                current.at(-1) === route
                  ? [{ app: appId, page: mainPage, params: {} }]
                  : current,
              )
            }
            onOpenDevice={(deviceId) => openDeviceSettings(devices, deviceId)}
            homeBackground={
              dashboardBackground[
                dashboards?.find((each) => each.kind === "home")?.background ??
                  "mocha"
              ]
            }
            me={me}
            core={core}
            live={live}
            devices={devices}
            onUpdating={setUpdateRunning}
            status={shownStatus}
            statusFailed={statusFailed}
            start={settings.start}
            onStarted={settings.onStarted}
            onAddDevicesStarted={
              addDevicesRequest &&
              (() =>
                setRoutes((current) =>
                  current.at(-1) === addDevicesRequest
                    ? [
                        ...current.slice(0, -1),
                        afterAddDevices(addDevicesRequest),
                      ]
                    : current,
                ))
            }
          />
        </SystemPageBoundary>
      ) : route?.app === placePages ? (
        route.page === "room" ? (
          <RoomPage
            key={routeKey}
            roomId={route.params.id ?? ""}
            devices={devices}
            apps={installed}
            entities={sectionEntities}
            openDevice={openRoomDevice}
            openThermostat={openDevice}
            openStatus={openRoomStatus}
            back={back}
          />
        ) : route.page === noRoomPage ? (
          <NoRoomPage
            key={routeKey}
            devices={devices}
            openDevice={openRoomDevice}
            back={back}
          />
        ) : (
          <CategoryPage
            key={routeKey}
            id={route.params.id ?? ""}
            devices={devices}
            live={live}
            openDevice={openDevice}
            openRoom={(id) => opener(placePages)("room", { id })}
            back={back}
          />
        )
      ) : route && routeApp && isDefaultPage ? (
        <DefaultAppPage
          key={`${routeApp.info.id}@${routeApp.info.version}:${routeApp.info.build ?? ""}`}
          app={routeApp.info}
          live={live}
          home={devices}
          openDevices={(filter) =>
            opener(settingsApp.id)(devicesSettingsPage, {
              driver: routeApp.info.id,
              ...(filter ? { filter } : {}),
            })
          }
          openSettings={settingsOf(route.app)}
          openStatus={() => opener(settingsApp.id)(systemSettingsPage)}
        />
      ) : route && routeApp && isAppPage ? null : isEditingHome ? (
        <EditHome devices={devices} home={home} />
      ) : (
        onDashboard &&
        // Until the devices have loaded, the dashboard shows what
        // it has; the guide only once the home is known to have none.
        (devices.loaded && devices.devices.length === 0 ? (
          <>
            <HomeAppsStatus
              open={() => opener(settingsApp.id)(systemSettingsPage)}
            />
            <SetupGuide
              devices={devices}
              live={live}
              person={me?.person?.name ?? null}
              open={settings.openSetup}
            />
          </>
        ) : (
          <>
            {devices.loaded && (
              <SetupLeft
                devices={devices}
                live={live}
                open={settings.openSetup}
              />
            )}
            <HomeStatus
              devices={devices}
              problems={shownStatus?.problems ?? []}
              notSetUp={shownStatus?.notSetUp}
              apps={installed}
              openAttention={settings.openSettings}
              openStatus={() => opener(settingsApp.id)(systemSettingsPage)}
              openMaintenance={() =>
                opener(settingsApp.id)(maintenanceSettingsPage)
              }
              openCategory={(id) =>
                setRoutes([
                  {
                    app: placePages,
                    page: "category",
                    params: { id },
                  },
                ])
              }
            />
            <HomeRooms
              devices={devices}
              onHome={home.devices}
              homeName={home.name}
              apps={installed}
              entities={sectionEntities}
              openRoom={(id) =>
                setRoutes([
                  {
                    app: placePages,
                    page: "room",
                    params: { id },
                  },
                ])
              }
              openNoRoom={() =>
                setRoutes([
                  {
                    app: placePages,
                    page: noRoomPage,
                    params: {},
                  },
                ])
              }
              openDevice={openDevice}
              onEdit={() => {
                const homeDashboard = dashboards?.find(
                  (each) => each.kind === "home",
                );
                if (homeDashboard) showDashboard(homeDashboard.id);
                setEditingHome(true);
              }}
            />
            <HomeWidgets
              apps={installed}
              cards={widgetCards}
              open={(app, page) => opener(app)(page)}
            />
          </>
        ))
      )}
    </>
  );
}

// The apps' pages drawn in frames: the one on screen, and those kept off
// it for a quick trip back (frames/kept-pages.ts).
function FramedAppPages({
  route,
  routeApp,
  apps,
  installed,
  isAppPage,
  isDefaultPage,
  openedByItsApp,
  back,
  opener,
  setRoutes,
  settingsOf,
  openAppDevice,
  hostUrl,
  deviceMode,
  isVeiled,
}: HomePageProps) {
  const devices = useHomeDevices();
  const shown =
    route && routeApp && isAppPage && !isDefaultPage
      ? { app: route.app, page: route.page, params: route.params }
      : undefined;
  const deviceCount = (app: string) =>
    devices.devices.filter((device) => device.driver === app).length;
  return (
    <KeptAppPages
      shown={shown}
      apps={apps}
      installed={installed}
      hostUrl={hostUrl}
    >
      {({ app, kept, isShown, onReady }) => (
        <>
          {isShown && (
            <AppNotice
              app={app.info}
              permissionsAre="settings"
              deviceCount={deviceCount(kept.app)}
              openSettings={openedByItsApp ? undefined : settingsOf(kept.app)}
              openStatus={() => opener(settingsApp.id)(systemSettingsPage)}
            />
          )}
          <WhileNotRunning
            app={app.info}
            // The page's sections, as they stand in it.
            className="flex shrink-0 grow flex-col gap-6"
          >
            <AppFrame
              app={app}
              page={kept.page}
              params={kept.params}
              shown={pageKey(kept)}
              isShown={isShown}
              onReady={onReady}
              open={opener(kept.app)}
              back={back}
              openSettings={settingsOf(kept.app)}
              openHousehold={(title) =>
                opener(settingsApp.id)(
                  householdSettingsPage,
                  title ? { from: title } : {},
                )
              }
              openAiModels={(title) =>
                opener(settingsApp.id)(
                  modelsSettingsPage,
                  title ? { from: title } : {},
                )
              }
              openDevice={(id, edit) => {
                // A draft is for one specific light, even on a multi-light device.
                const tile = devices.tiles.find(
                  (each) =>
                    each.deviceId === id &&
                    (!edit || each.capabilityId === edit.capability),
                );
                if (tile) openAppDevice(tile, edit);
                else edit?.finish();
              }}
              addDevices={(returnParams, title) =>
                setRoutes((current) => {
                  if (!route || current.at(-1) !== route) return current;
                  const origin = returnParams
                    ? { ...route, params: { ...route.params, ...returnParams } }
                    : route;
                  return [
                    ...current.slice(0, -1),
                    origin,
                    {
                      app: settingsApp.id,
                      page: devicesSettingsPage,
                      // Back names the page it returns to.
                      params: {
                        add: "true",
                        ...(title ? { from: title } : {}),
                      },
                    },
                  ];
                })
              }
              mode={deviceMode}
              household={devices.places?.home}
              isAway={isVeiled}
            />
          </WhileNotRunning>
        </>
      )}
    </KeptAppPages>
  );
}

// Keep the shell available if a system page still fails after a reload.
class SystemPageBoundary extends Component<
  { page: SystemPage; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return <SystemPageFailed page={this.props.page} />;
  }
}

type SystemPage = keyof (typeof homeWords)["en"]["didntOpen"];

// What a system page that failed says in its place, and Reload.
function SystemPageFailed(props: { page: SystemPage }) {
  const { language, words } = useWords(homeWords);
  return (
    <div lang={language} className="flex flex-col items-start gap-2">
      <Problem title={words.didntOpen[props.page]}>{words.wentWrong}</Problem>
      <Button variant="outline" onClick={() => location.reload()}>
        {words.reload}
      </Button>
    </div>
  );
}
