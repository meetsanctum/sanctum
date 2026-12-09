import type {
  LiveMessage,
  NotificationBarItem,
  NotificationBarPlaying,
} from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";

import type { Route } from "./apps";
import { coreJson } from "./core-fetch";
import { useLiveSnapshot } from "./live-snapshot";
import { showsMachine } from "./notification-bar-machine";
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
 * Whether an item shows on a page. Sanctum's own, its apps starting and its
 * update, show on every page; something playing on dashboards, Media's
 * page and the pages of the rooms it plays in; a machine on dashboards and
 * its room's page. A kind this screen doesn't know, from a newer core,
 * shows nowhere.
 */
export function isShownOn(item: NotificationBarItem, page: BarPage): boolean {
  switch (item.kind) {
    case "starting":
    case "updating":
      return true;
    case "playing":
      return showsPlayback(item, page);
    case "machine":
      return showsMachine(item, page);
    default:
      return false;
  }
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

/**
 * Someone opened Updates, where a failed update says what happened, so the
 * bar no longer needs to. Nothing is lost if the core doesn't hear it: the
 * next time Updates opens says so again.
 */
export function markUpdateSeen() {
  return markSeen("update");
}

/**
 * Someone opened a machine's page from its Finished, which then leaves
 * every screen. If the core doesn't hear it, the item still goes after its
 * 5 minutes.
 */
export const markMachineSeen = (id: string) => markSeen(id);

function markSeen(id: string) {
  return coreJson<void>("/api/notification-bar/seen", {
    method: "POST",
    json: { id },
  }).catch(() => undefined);
}
