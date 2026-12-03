import {
  languageIds,
  type EntityInfo,
  type Language,
} from "@meetsanctum/app-sdk";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { Gate } from "../app-host/gate.js";
import { entitiesForPage } from "../app-host/page-requests.js";
import { parseRequest } from "../auth/callers.js";
import type { Principal } from "../auth/clients.js";
import { entityIn, type ShownAs } from "./cards.js";
import type { Entities } from "./entities.js";

// Entities' client route: what the installed apps bring to the home, for
// dashboards, app pages and each app's catalog in Settings → Apps, for every
// client. Widgets' cards are in the language the client reads, as are the
// pages it shows.
//
//   GET /api/entities?app=&type=   EntityInfo[], of one app or one type if
//                                  asked

const query = z.object({
  app: z.string().min(1).max(128).optional(),
  type: z.string().min(1).max(128).optional(),
  tileLanguage: z.enum(languageIds).optional().catch(undefined),
});

export function registerEntityRoutes(
  app: FastifyInstance,
  options: {
    entities: Entities;
    gate: Gate;
    // The language a client reads apps' words in.
    language: (principal: Principal) => Language;
    shownAs: ShownAs;
  },
) {
  const { entities, gate } = options;

  app.get("/api/entities", async (request): Promise<EntityInfo[]> => {
    gate.admit(request.principal!, { tier: "read" });
    const language = options.language(request.principal!);
    const { tileLanguage, ...filter } = parseRequest(query, request.query);
    return entitiesForPage(request, entities.list(filter)).map((entity) => {
      const shown = options.shownAs(entity.app, entity.type);
      return entityIn(
        entity,
        shown === "tile" ? (tileLanguage ?? language) : language,
        shown,
      );
    });
  });
}
