import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import { serviceScopes } from "./lan.js";
import { AppRefusal } from "../apps/refusal.js";
import {
  ServiceBusyError,
  ServiceRequestError,
  UnknownServiceError,
  type Services,
} from "./services.js";
import { OperationConflictError } from "../operations.js";
import { adapterChange, AdapterConflict } from "./adapter-settings.js";
import { zigbeeAdapters } from "./zigbee-coordinator-profiles.js";

// The services API on the manager's socket, which only the core reaches. The
// core asks on behalf of an app that holds a `services:<name>` permission,
// or for a service it uses itself:
//
//   GET    /api/services                         every service and its state
//   GET    /api/services/:service                one service
//   PUT    /api/services/:service/apps/:app      the app needs it; returns
//                                                its connection details
//   PUT    /api/services/:service/apps/:app/lan  confirm exact local network grants
//   DELETE /api/services/:service/apps/:app      the app no longer needs it
//   PUT    /api/services/:service/core           the core wants it for itself
//   DELETE /api/services/:service/core           the core no longer does
//   DELETE /api/services/:service/data           erase its own data once no
//                                                app needs it and it has
//                                                stopped; refused (409) before
//   GET    /api/services/matter-server/diagnostics   check the active controller link
//   GET    /api/services/zigbee2mqtt/coordinator the coordinators plugged in
//   PUT    /api/services/zigbee2mqtt/coordinator choose one: { path, adapter? }

const params = z.object({ service: z.string(), app: z.string() });
const coordinatorBody = z.object({
  path: z.string().min(1).max(512),
  adapter: z.enum(zigbeeAdapters).optional(),
});

function fail(reply: FastifyReply, error: unknown) {
  if (error instanceof AppRefusal) {
    return reply.code(error.status).send({ error: error.message });
  }
  if (error instanceof UnknownServiceError) {
    return reply.code(404).send({ error: error.message });
  }
  if (error instanceof ServiceRequestError) {
    return reply.code(400).send({ error: error.message });
  }
  if (error instanceof ServiceBusyError) {
    return reply.code(409).send({ error: error.message });
  }
  throw error;
}

export function registerServiceRoutes(
  app: FastifyInstance,
  services: Services | undefined,
) {
  if (!services) {
    const unavailable = async (_request: unknown, reply: FastifyReply) =>
      reply.code(503).send({ error: "This manager supervises no host" });
    app.all("/api/services", unavailable);
    app.all("/api/services/*", unavailable);
    return;
  }

  app.get("/api/services", async () => ({ services: services.list() }));

  app.get<{ Params: { service: string } }>(
    "/api/services/:service",
    async (request, reply) => {
      const service = await services.endpoint(request.params.service);
      if (!service) {
        return reply.code(404).send({ error: "No such service" });
      }
      return { service };
    },
  );

  app.put("/api/services/:service/apps/:app", async (request, reply) => {
    const { service, app } = params.parse(request.params);
    try {
      return await services.need(service, app);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put("/api/services/:service/apps/:app/lan", async (request, reply) => {
    const { service, app } = params.parse(request.params);
    const body = z
      .strictObject({ scopes: serviceScopes })
      .safeParse(request.body);
    if (!body.success)
      return reply.code(400).send({ error: "Invalid service network grants" });
    try {
      return await services.need(service, app, body.data.scopes);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete("/api/services/:service/apps/:app", async (request, reply) => {
    const { service, app } = params.parse(request.params);
    try {
      await services.release(service, app);
      return reply.code(204).send();
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.put<{ Params: { service: string } }>(
    "/api/services/:service/core",
    async (request, reply) => {
      try {
        return await services.wantForCore(request.params.service);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.delete<{ Params: { service: string } }>(
    "/api/services/:service/core",
    async (request, reply) => {
      try {
        await services.releaseForCore(request.params.service);
        return reply.code(204).send();
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.delete<{ Params: { service: string } }>(
    "/api/services/:service/data",
    async (request, reply) => {
      try {
        await services.eraseData(request.params.service);
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof OperationConflictError) {
          return reply.code(409).send({ error: error.message });
        }
        return fail(reply, error);
      }
    },
  );

  app.get("/api/services/matter-server/diagnostics", () =>
    services.matterDiagnostics(),
  );

  app.get("/api/services/zigbee2mqtt/adapter", () =>
    services.adapterSettings(),
  );
  app.put("/api/services/zigbee2mqtt/adapter", async (request, reply) => {
    const choice = adapterChange.safeParse(request.body);
    if (!choice.success)
      return reply.code(400).send({ error: "Invalid adapter configuration" });
    try {
      return await services.configureAdapter(choice.data);
    } catch (error) {
      if (
        error instanceof OperationConflictError ||
        error instanceof AdapterConflict
      )
        return reply.code(409).send({ error: error.message });
      return fail(reply, error);
    }
  });

  app.get("/api/services/zigbee2mqtt/coordinator", async () =>
    services.zigbeeCoordinators(),
  );

  app.put("/api/services/zigbee2mqtt/coordinator", async (request, reply) => {
    const body = coordinatorBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "Invalid coordinator choice" });
    }
    try {
      return await services.chooseZigbeeCoordinator(
        body.data.path,
        body.data.adapter,
      );
    } catch (error) {
      return fail(reply, error);
    }
  });
}
