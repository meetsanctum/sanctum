import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { Gate } from "../app-host/gate.js";
import { changedBy, parseRequest } from "../auth/callers.js";
import type { Displays } from "./displays.js";

// Wall displays on or off, for Settings → Linked Devices. Every client may
// turn them on or off, a display too; it restarts the core, so the gate
// holds it back from anything without a person or a shared client behind
// it, as Restart.
//
//   GET /api/displays   { on, port, homeAssistantPort }
//   PUT /api/displays   { on, homeAssistant? } → 202, and every client
//                       hears the restart. Home Assistant compatibility left
//                       out stays as it is, and goes off with displays.

const choice = z.object({
  on: z.boolean(),
  homeAssistant: z.boolean().optional(),
});

export function registerDisplayRoutes(
  app: FastifyInstance,
  options: { displays: Displays; gate: Gate },
) {
  const { displays, gate } = options;

  app.get("/api/displays", async () => displays.status());

  app.put("/api/displays", async (request, reply) => {
    gate.admit(request.principal!, { tier: "destructive" });
    const set = parseRequest(choice, request.body);
    await displays.set(changedBy(request.principal!), set);
    return reply.code(202).send({ on: set.on });
  });
}
