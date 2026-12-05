import type {
  LiveMessage,
  NotificationBarItem,
  NotificationBarPlaying,
} from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";

import type { Route } from "./apps";
import { coreJson } from "./core-fetch";
import { useLiveSnapshot } from "./live-snapshot";
import { placePages } from "./place-pages";

// The notification bar's items as the core keeps them for the whole home
// (GET /api/notification-bar, then "notificationBar" on the live feed), so
// every screen has the same list, front first, and each shows the items
// that belong to the page it is on.

async function readItems() {
  const { items } = await coreJson<{ items: readonly NotificationBarItem[] }>(
    "/api/notification-bar",
  );
  return items;
}

const itemsFromMessage = (message: LiveMessage) =>
  message.type === "notificationBar" ? message.items : undefined;

export function useNotificationBarItems(live: LiveFeed) {
  const {
    value: items,
    read,
    stop,
  } = useLiveSnapshot(live, [], readItems, itemsFromMessage);
  return { items, read, stop };
}

/**
 * The page a screen is on, as the bar scopes its items: a dashboard, Home
 * among them, a room's page or a category's; every other page, Settings and
 * apps' pages among them, is `other`.
 */
export type BarPage =
  | { kind: "dashboard" }
  | { kind: "room"; id: string }
  | { kind: "category"; id: string }
  | { kind: "other" };

export function barPageOf(route: Route | undefined): BarPage {
  if (!route) return { kind: "dashboard" };
  if (route.app !== placePages) return { kind: "other" };
  const id = route.params.id ?? "";
  if (route.page === "room") return { kind: "room", id };
  if (route.page === "category") return { kind: "category", id };
  return { kind: "other" };
}

/**
 * Playback appears on dashboards, Media and the rooms where it plays.
 */
export function showsPlayback(
  item: NotificationBarPlaying,
  page: BarPage,
): boolean {
  switch (page.kind) {
    case "dashboard":
      return true;
    case "room":
      return item.rooms.includes(page.id);
    case "category":
      return page.id === "media";
    case "other":
      return false;
  }
}
