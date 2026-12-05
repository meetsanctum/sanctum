import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { Gate } from "../app-host/gate.js";
import { parseRequest } from "../auth/callers.js";
import type { NotificationBar } from "./notification-bar.js";

// The notification bar's items, for every client that reads the home: the
// same list /api/live sends as it changes.
//
//   GET  /api/notification-bar        { items }, front first
//   POST /api/notification-bar/seen   { id } → 204, someone saw that item

const seen = z.object({ id: z.string().min(1).max(256) });

export function registerNotificationBarRoutes(
  app: FastifyInstance,
  options: {
    notificationBar: Pick<NotificationBar, "items" | "seen">;
    gate: Gate;
  },
) {
  const { notificationBar, gate } = options;

  app.get(
    "/api/notification-bar",
    async (request): Promise<{ items: NotificationBarItem[] }> => {
      gate.admit(request.principal!, { tier: "read" });
      return { items: notificationBar.items() };
    },
  );

  // A failed update stays on the bar until someone opens Updates, which
  // says what happened.
  app.post("/api/notification-bar/seen", async (request, reply) => {
    gate.admit(request.principal!, { tier: "write" });
    const { id } = parseRequest(seen, request.body ?? {});
    notificationBar.seen(id);
    return reply.code(204).send();
  });
}
