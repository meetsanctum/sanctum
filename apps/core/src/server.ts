import cors from "@fastify/cors";
import type { ClientTransport } from "@meetsanctum/auth-protocol";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerFactory,
} from "fastify";
import fastifyPlugin from "fastify-plugin";
import { createServer as createHttpsServer, type Server } from "node:https";

import { registerActivityRoutes } from "./activity/routes.js";
import { createAgentLimiter } from "./agents/limits.js";
import { registerMcpRoute } from "./agents/mcp.js";
import { registerAgentRoutes } from "./agents/routes.js";
import { registerModelRoutes } from "./models/routes.js";
import { ActionCallError } from "./app-host/errors.js";
import { registerPageRequests } from "./app-host/page-requests.js";
import { registerAppRoutes } from "./app-host/routes.js";
import { registerBlobRoutes } from "./blobs/routes.js";
import { registerSpeechRoutes } from "./speech/routes.js";
import { AuthError } from "./auth/errors.js";
import { registerAuth } from "./auth/routes.js";
import type { CoreConfig } from "./config.js";
import { DashboardsError } from "./dashboards/dashboards.js";
import { registerDashboardRoutes } from "./dashboards/routes.js";
import { registerDeviceRoutes } from "./devices/routes.js";
import { registerHomeAssistantCheck } from "./display/home-assistant.js";
import { registerDisplayRoutes } from "./display/routes.js";
import { registerDisplayRules } from "./display/rules.js";
import { registerShell } from "./display/shell.js";
import { registerEntityRoutes } from "./entities/routes.js";
import { registerHistoryRoutes } from "./history/routes.js";
import type { CoreLifecycle } from "./lifecycle.js";
import type { Modules } from "./modules.js";
import { PeopleError } from "./people/people.js";
import { registerPeopleRoutes } from "./people/routes.js";
import { PlacesError } from "./places/places.js";
import { registerPageRoutes } from "./pages/routes.js";
import { registerPinRoutes } from "./pins/routes.js";
import { registerNotificationBarRoutes } from "./notification-bar/routes.js";
import { registerOutsideRoutes } from "./outside/routes.js";
import { registerPlacesRoutes } from "./places/routes.js";
import { registerSystemRoutes } from "./system/routes.js";
import { SystemError } from "./system/errors.js";
import { registerWorkflowRoutes } from "./workflows/routes.js";
import { WorkflowsError } from "./workflows/workflows.js";

// The core's private key and the chain it serves (certificate.ts).
export type CoreHttps = { key: string; cert: string };

export function createServer(
  config: Pick<CoreConfig, "allowedOrigins" | "version">,
  options: Pick<
    Modules,
    | "auth"
    | "people"
    | "system"
    | "displays"
    | "places"
    | "languageOf"
    | "typedLanguage"
    | "dashboards"
    | "pins"
    | "notificationBar"
    | "devices"
    | "lights"
    | "pairing"
    | "presses"
    | "firmware"
    | "cycles"
    | "problems"
    | "found"
    | "entities"
    | "history"
    | "outside"
    | "gate"
    | "activity"
    | "activityViews"
    | "agentsCanUse"
    | "agentTools"
    | "logAgentLimited"
    | "models"
    | "apps"
    | "availableApps"
    | "appAdding"
    | "appRemoving"
    | "appDeleting"
    | "hardwareOffers"
    | "pages"
    | "workflows"
    | "blobs"
    | "hearing"
  > & {
    // The core's phase and readiness (lifecycle.ts): only the health check
    // answers while an update is on trial, until the manager commits it.
    lifecycle: Pick<CoreLifecycle, "phase" | "readiness">;
    startedAfterUpdate: boolean;
    now?: () => Date;
    // HTTPS and WSS on the host; none only for `pnpm dev` and tests.
    https?: CoreHttps;
    // The listener this server answers: the core's own, or the display
    // port, where wall displays connect over plain HTTP. Each request knows
    // it by the server it came in on, never by what it says.
    transport?: ClientTransport;
    // The shell built into the core's image, which the display port serves.
    clientDir?: string;
  },
) {
  const transport = options.transport ?? "pinned";
  const display = transport === "display";
  const { lifecycle } = options;
  const updatePending = () => lifecycle.readiness() === "healthOnly";
  const { https } = options;
  // The live WebSocket upgrades on the same server, so it is WSS too.
  const serverFactory: FastifyServerFactory | undefined =
    https && ((handler) => createHttpsServer(https, handler));
  const app = Fastify({
    logger: false,
    bodyLimit: 64 * 1024,
    ...(serverFactory && { serverFactory }),
  });
  const startedAt = Date.now();

  // Clients are not always served by the core (native shells load the UI from
  // their own origin), so listed origins may read the core's responses,
  // refusals included.
  // The display port serves its shell itself, so nothing else reads it.
  app.register(cors, { origin: display ? [] : config.allowedOrigins });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (
      error instanceof AuthError ||
      error instanceof ActionCallError ||
      error instanceof SystemError
    ) {
      return reply.code(error.status).send({ error: error.code });
    }
    if (error instanceof PeopleError) {
      return reply
        .code(error.code === "last_login" ? 409 : 404)
        .send({ error: error.code });
    }
    if (error instanceof PlacesError) {
      const status = {
        not_found: 404,
        location_unavailable: 502,
        time_zone_needed: 400,
        invalid_order: 400,
      } as const;
      return reply.code(status[error.code]).send({ error: error.code });
    }
    if (error instanceof DashboardsError) {
      return reply
        .code(error.code === "not_found" ? 404 : 409)
        .send({ error: error.code });
    }
    if (error instanceof WorkflowsError) {
      if (error.code === "invalid_workflow") {
        return reply
          .code(400)
          .send({ error: error.code, problems: error.problems });
      }
      return reply
        .code(
          error.code === "not_found"
            ? 404
            : error.code === "stopping"
              ? 503
              : 409,
        )
        .send({ error: error.code });
    }
    // Fastify's own refusals, such as a malformed or oversized body.
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: "invalid_request" });
    }
    console.error(error);
    return reply.code(500).send({ error: "internal" });
  });

  // Registered after CORS, so its hooks run first and every answer carries
  // its headers.
  app.register(
    fastifyPlugin(async (core) => {
      // Before anything else answers: whom the display port serves at all.
      if (display) registerDisplayRules(core);

      core.addHook("onRequest", async (request, reply) => {
        if (updatePending() && request.url.split("?")[0] !== "/api/health") {
          return reply
            .code(503)
            .header("retry-after", "5")
            .send({ error: "update_pending" });
        }
      });

      core.get("/api/health", { config: { public: true } }, async () => ({
        service: "core",
        status: "ok",
        version: config.version,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        updatePending: updatePending(),
        phase: lifecycle.phase(),
        readiness: lifecycle.readiness(),
      }));

      const { auth, people, places, devices, lights, pairing, gate, activity } =
        options;
      await registerAuth(core, {
        auth,
        people,
        languageOf: options.languageOf,
        transport,
        version: config.version,
      });
      registerPageRequests(core, { host: options.apps });
      registerPeopleRoutes(core, { people });
      registerSystemRoutes(core, {
        ...options.system,
        gate,
        apps: options.apps,
      });
      registerDisplayRoutes(core, { displays: options.displays, gate });
      registerPlacesRoutes(core, {
        places,
        devices,
        entities: options.entities,
        apps: options.apps,
        workflows: options.workflows,
      });
      registerDashboardRoutes(core, { dashboards: options.dashboards, gate });
      registerPinRoutes(core, { pins: options.pins, gate });
      registerNotificationBarRoutes(core, {
        notificationBar: options.notificationBar,
        gate,
      });
      registerDeviceRoutes(core, {
        devices,
        lights,
        pairing,
        presses: options.presses,
        firmware: options.firmware,
        cycles: options.cycles,
        problems: options.problems,
        found: options.found,
        gate,
        activity,
        language: options.languageOf,
      });
      registerEntityRoutes(core, {
        entities: options.entities,
        gate,
        language: options.languageOf,
        shownAs: (app, type) => options.apps.shownAs(app, type),
      });
      registerHistoryRoutes(core, { history: options.history, gate });
      registerOutsideRoutes(core, { outside: options.outside, gate });
      registerActivityRoutes(core, {
        activity,
        views: options.activityViews,
        gate,
        language: options.languageOf,
      });
      registerAgentRoutes(core, {
        canUse: options.agentsCanUse,
        gate,
        language: options.languageOf,
      });
      registerModelRoutes(core, { models: options.models, gate });
      registerMcpRoute(core, {
        tools: options.agentTools,
        limiter: createAgentLimiter(),
        logLimited: options.logAgentLimited,
        duringCall: (callId, work) => activity.duringCall(callId, work),
        isActiveAgent: (id) => auth.clients.isActiveAgent(id),
        version: config.version,
      });
      registerAppRoutes(core, {
        host: options.apps,
        available: options.availableApps,
        adding: options.appAdding,
        removing: options.appRemoving,
        deleting: options.appDeleting,
        offers: options.hardwareOffers,
        gate,
        authenticate: auth.authenticate,
        language: options.typedLanguage,
        isModelSource: (id) => options.models.source(id) !== null,
        screenLanguage: options.languageOf,
        startedAfterUpdate: options.startedAfterUpdate,
        transport,
      });
      registerWorkflowRoutes(core, {
        workflows: options.workflows,
        gate,
        language: options.languageOf,
      });
      registerBlobRoutes(core, { blobs: options.blobs, gate });
      registerSpeechRoutes(core, { hearing: options.hearing, gate });
      // Only the desktop app's shell, and those a development stack allows,
      // may show an app's page in a frame; on the display port, only the
      // shell it serves itself.
      registerPageRoutes(core, {
        pages: options.pages,
        frameAncestors: display
          ? ["'self'"]
          : ["app://sanctum", ...config.allowedOrigins],
        transport,
      });
      if (display && options.clientDir) {
        registerShell(core, { dir: options.clientDir });
      }
      // Displays made for Home Assistant check for it before they open the
      // shell, while the household has compatibility on.
      if (display && options.displays.status().homeAssistantPort !== null) {
        registerHomeAssistantCheck(core);
      }
    }),
  );

  return app;
}

// Swaps in a renewed certificate: new connections get it, and open ones,
// WebSockets included, carry on.
export function renewCertificate(app: FastifyInstance, next: CoreHttps) {
  // An HTTPS server whenever the core was created with `https`.
  (app.server as unknown as Server).setSecureContext(next);
}
