import {
  outsideChange,
  type OutsideHistory,
  type OutsideSettings,
} from "@meetsanctum/app-sdk";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { Gate } from "../app-host/gate.js";
import { changedBy, parseRequest } from "../auth/callers.js";
import { outsideHistoryQuery, type Outside } from "./outside.js";

// The outside temperature's client routes: the choice, the reading and what
// can be chosen for every client, shared ones included, since it names no
// one, and its history as History reads a device's. Every client chooses
// the source, as it chooses the home's other details.
//
//   GET  /api/outside                                  OutsideSettings
//   POST /api/outside/update   { chosen?, weatherHistoryKept? } → OutsideSettings
//   GET  /api/history/outside?period=&from=&to=         OutsideHistory

export function registerOutsideRoutes(
  app: FastifyInstance,
  options: { outside: Outside; gate: Gate },
) {
  const { outside, gate } = options;
  const reads = (request: FastifyRequest) =>
    gate.admit(request.principal!, { tier: "read" });

  app.get("/api/outside", async (request): Promise<OutsideSettings> => {
    reads(request);
    return outside.settings();
  });

  app.post("/api/outside/update", async (request): Promise<OutsideSettings> =>
    outside.change(
      changedBy(request.principal!),
      parseRequest(outsideChange, request.body),
    ),
  );

  app.get("/api/history/outside", async (request): Promise<OutsideHistory> => {
    reads(request);
    return outside.history(parseRequest(outsideHistoryQuery, request.query));
  });
}
