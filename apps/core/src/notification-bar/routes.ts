import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import type { FastifyInstance } from "fastify";

import type { Gate } from "../app-host/gate.js";
import type { NotificationBar } from "./notification-bar.js";

// The notification bar's items, for every client that reads the home: the
// same list /api/live sends as it changes, which a client opens first.
//
//   GET /api/notification-bar   { items }, front first

export function registerNotificationBarRoutes(
  app: FastifyInstance,
  options: { notificationBar: Pick<NotificationBar, "items">; gate: Gate },
) {
  const { notificationBar, gate } = options;

  app.get(
    "/api/notification-bar",
    async (request): Promise<{ items: NotificationBarItem[] }> => {
      gate.admit(request.principal!, { tier: "read" });
      return { items: notificationBar.items() };
    },
  );
}
