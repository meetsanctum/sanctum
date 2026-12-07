import type { ComponentProps } from "react";
import type { DashboardInfo } from "@meetsanctum/app-sdk";
import { useWords } from "@meetsanctum/ui-sdk";

import type { Route } from "./apps";
import { appOnShow, appsPage, pinningPage, type ListedApp } from "./apps-page";
import { dashboardBackground } from "./dashboards";
import { useKeyedHandlers } from "./keyed-handlers";
import { placePages, SidebarPlaces } from "./place-pages";
import { SidebarContent } from "./sidebar";
import { SidebarPins } from "./sidebar-pins";
import { sidebarWords } from "./sidebar-words";
import type { SidebarLayout } from "./sidebar-state";
import { useHomeDevices } from "./home-devices";
import type { Account } from "./user-menu";

// The signed-in screen's sidebar, docked or floating: the household's pins
// this client can open, in their order, each marked while its app is on
// show, then Apps, marked on Apps and on the page of an app that isn't
// pinned; the home's dashboards; and the categories and rooms. Choosing
// anything replaces what is on show and takes a floating sidebar away.
export function HomeSidebar(props: {
  isFloating: boolean;
  isVeiled: boolean;
  layout: SidebarLayout;
  routes: Route[];
  /** What Apps lists, and what may be pinned. */
  listed: ListedApp[];
  pins: string[] | undefined;
  dashboards: DashboardInfo[] | undefined;
  /** The dashboard this client shows. */
  shown: DashboardInfo | undefined;
  showDashboard: (id: string) => void;
  go: (routes: Route[]) => void;
  account?: Account;
  /** Opens the chat with the Assistant, while it's on. */
  onAsk?: () => void;
}) {
  const { layout, routes, go } = props;
  const { words } = useWords(sidebarWords);
  const route = routes.at(-1);
  const onShow = appOnShow(routes);
  const pinned = props.pins?.flatMap((id) => {
    const app = props.listed.find((each) => each.id === id);
    return app ? [app] : [];
  });
  const appsCurrent =
    route?.app === appsPage ||
    (route !== undefined &&
      route.app !== placePages &&
      !pinned?.some((app) => app.id === onShow));
  const openApps = () => go([{ app: appsPage, page: "main", params: {} }]);
  const dashboards = props.dashboards ?? [];
  const showDashboard = useKeyedHandlers(
    (id: string) => {
      props.showDashboard(id);
      go([]);
    },
    dashboards.map(({ id }) => id),
  );
  return (
    <SidebarContent
      isInert={props.isVeiled || (!props.isFloating && !layout.docked)}
      toggle={
        props.isFloating
          ? {
              label: layout.canDock ? words.keepShown : words.hide,
              onClick: layout.keepShown,
            }
          : undefined
      }
      pins={
        <SidebarPins
          apps={pinned?.map((app) => ({
            ...app,
            current: onShow === app.id,
            onOpen: () => {
              app.onOpen();
              layout.close();
            },
          }))}
          appsCurrent={appsCurrent}
          openApps={openApps}
          pinApps={() => go([{ app: appsPage, page: pinningPage, params: {} }])}
        />
      }
      dashboards={dashboards.map(({ id, name, background, kind }) => ({
        id,
        name,
        background: dashboardBackground[background],
        home: kind === "home",
        current: routes.length === 0 && id === props.shown?.id,
        onSelect: showDashboard(id),
      }))}
      account={
        props.account && {
          ...props.account,
          onProfile: () => {
            props.account?.onProfile();
            layout.close();
          },
          onSettings: () => {
            props.account?.onSettings();
            layout.close();
          },
        }
      }
      onMenuOpenChange={layout.hold}
      onAsk={
        props.onAsk &&
        (() => {
          props.onAsk?.();
          layout.close();
        })
      }
    >
      <HomeSidebarPlaces
        current={
          routes.length === 1 && route?.app === placePages
            ? { page: route.page, params: route.params }
            : null
        }
        open={(page, params) =>
          // A place in the sidebar replaces what is on show.
          go([{ app: placePages, page, params }])
        }
      />
    </SidebarContent>
  );
}

// The categories and rooms, the sidebar's only part that a device's change
// draws again.
function HomeSidebarPlaces(
  props: Omit<ComponentProps<typeof SidebarPlaces>, "devices">,
) {
  const devices = useHomeDevices();
  return <SidebarPlaces {...props} devices={devices} />;
}
