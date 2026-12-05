import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Route } from "./apps";
import { coreJson } from "./core-fetch";
import { placePages } from "./place-pages";

// The notification bar's items as the core keeps them for the whole home
// (GET /api/notification-bar, then "notificationBar" on the live feed), so
// every screen has the same list, front first, and each shows the items
// that belong to the page it is on.

export function useNotificationBarItems(live: LiveFeed) {
  const [items, setItems] = useState<readonly NotificationBarItem[]>([]);
  const revision = useRef(0);

  const stop = useCallback(() => {
    revision.current += 1;
  }, []);

  const read = useCallback(async () => {
    const id = ++revision.current;
    try {
      const result = await coreJson<{ items: NotificationBarItem[] }>(
        "/api/notification-bar",
      );
      if (id === revision.current) setItems(result.items);
    } catch {
      // The live feed or the next read brings the current list.
    }
  }, []);

  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type !== "notificationBar") return;
          stop();
          setItems(message.items);
        },
      }),
    [live, stop],
  );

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
 * Whether an item shows on a page. Sanctum's own, such as its apps
 * starting, show on every page, and a dashboard shows everything.
 * Something playing shows on its rooms' pages and on Media's, where
 * everything playing does, and on no other page.
 */
export function isShownOn(item: NotificationBarItem, page: BarPage): boolean {
  if (item.kind === "starting") return true;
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
