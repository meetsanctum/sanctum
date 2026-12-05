import {
  assistantAppId,
  compare,
  assistantPromptSchema,
  threadIdSchema,
  pickManifest,
  type AppGoBack,
  type AppRunning,
  type AppInfo,
  type AppSettings,
  type AppRemoval,
  type AvailableApp,
  type HardwareOffer,
  type Language,
  type ManifestInfo,
} from "@meetsanctum/app-sdk";
import type { ClientTransport } from "@meetsanctum/auth-protocol";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { Auth } from "../auth/auth.js";
import type { Principal } from "../auth/clients.js";
import { AuthError } from "../auth/errors.js";
import { bearerToken } from "../auth/tokens.js";
import type { AppAdding } from "./adding.js";
import type { AppDeleting } from "./deleting.js";
import type { HardwareOffers } from "./hardware-offers.js";
import type { AppRemoving } from "./removing.js";
import type { AvailableApps } from "./available.js";
import { ActionCallError } from "./errors.js";
import type { Gate } from "./gate.js";
import type { AppHost } from "./host.js";

// The client routes to apps:
//
//   GET  /api/apps                            AppInfo[]: the installed apps,
//                                             for the app overview
//   GET  /api/apps/available                  AvailableApp[]: the apps
//                                             Sanctum brings that the home
//                                             hasn't added, each with what
//                                             keeps it from being added now
//   POST /api/apps/add                        { id, version, offerId? }: adds one of
//                                             those at the version its sheet
//                                             showed, and answers its
//                                             AppInfo once it's installed;
//                                             refused as a conflict once it's
//                                             added, another version is
//                                             there or its offer has ended,
//                                             and as unavailable while
//                                             something keeps it from being
//                                             added
//   GET  /api/apps/:appId/removal             AppRemoval: what removing it
//                                             takes from the home, for its
//                                             dialog
//   POST /api/apps/:appId/remove              removes it, but a system app
//                                             (forbidden), and not while it
//                                             updates or goes back (conflict)
//   GET  /api/hardware/offer                  { offer }: the app a Zigbee
//                                             stick plugged in offers, or null
//   POST /api/hardware/offer/dismiss          { id }: no to it, on every
//                                             client; conflict once it ended
//   POST /api/apps/:appId/data/delete         deletes a removed app's data
//                                             now; refused (conflict) while
//                                             its removal is under way or
//                                             it's added again, and
//                                             unavailable with a manager
//                                             that can't
//   GET  /api/apps/:appId/manifest            StaticManifest: its
//                                             sanctum-app.json, for its
//                                             settings page
//   POST /api/apps/:appId/actions/:actionId   the body is the action's input;
//                                             the answer is its output
//   GET  /api/apps/:appId/settings            AppSettings: its settings,
//                                             with its schema's defaults
//   POST /api/apps/:appId/settings/update     { [name]: value | null }:
//                                             changes some, null goes back
//                                             to the default; answers
//                                             AppSettings
//   POST /api/apps/:appId/off                 { off }: turns it off or on
//   POST /api/apps/:appId/restart             starts again an app its supervisor
//                                             gave up on
//   GET  /api/apps/:appId/go-back             { to }: what going back from its
//                                             last update would return to, or null
//   POST /api/apps/:appId/go-back             { id }: goes back to the confirmed copy
//   POST /api/apps/:appId/update/allow        { id }: allows the version that
//                                             waits (AppInfo.waiting), granting
//                                             what it newly needs and starting
//                                             its update; conflict for another id
//   GET  /api/apps/:appId/running             { running }: how one in its own
//                                             container is running now, or null
//   POST /api/assistant/ask                   { text, thread?, source? }: a
//                                             typed request, asking the
//                                             model source given, one of
//                                             the home's (else not_found);
//                                             { request, thread }
//   POST /api/assistant/stop                  { request }: { stopped }
//   GET  /api/assistant/threads               ?archived=true&after=: the
//                                             household's conversations,
//                                             newest first, a page at a
//                                             time, each saying whether a
//                                             request runs in it
//   GET  /api/assistant/threads/:thread       ?before=: one, with its
//                                             exchanges, a page back at a
//                                             time, and its active request's id
//   POST /api/assistant/threads/archive       { thread, archived }
//   POST /api/assistant/threads/delete        { thread }
//   POST /api/assistant/threads/delete-all    { deleted }: every one
//   POST /api/apps/:appId/permissions/update  { permission, granted }:
//                                             grants one it asks for or
//                                             takes it away; answers its
//                                             AppInfo, paused while one it
//                                             needs is off. A service
//                                             goes off once the manager has
//                                             taken it back, and the change
//                                             fails as unavailable when it
//                                             cannot
//
// They sit behind Auth's request check like every route that is not public,
// so the host always gets the caller's principal.

const appParams = z.object({ appId: z.string().min(1).max(128) });

// The core picks its language from who asked, so a client never asks for
// one the Assistant has no words for. A request goes on in the thread it
// names, or starts a new one, and asks the model source its conversation
// chose, or the one in use.
const askBody = assistantPromptSchema.pick({ text: true }).extend({
  thread: threadIdSchema.toLowerCase().optional(),
  source: z.uuid().toLowerCase().optional(),
});
const stopBody = z.strictObject({ request: z.uuid().toLowerCase() });
const thread = threadIdSchema.toLowerCase();
const threadsQuery = z.strictObject({
  archived: z.enum(["true", "false"]).optional(),
  after: z.string().max(64).optional(),
});
const threadQuery = z.strictObject({
  before: z.coerce.number().int().positive().optional(),
});
const archiveBody = z.strictObject({ thread, archived: z.boolean() });
const threadBody = z.strictObject({ thread });
const params = appParams.extend({ actionId: z.string().min(1).max(128) });
const turnOff = z.strictObject({ off: z.boolean() });
const confirmedId = z.string().min(1).max(64);
const confirmation = z.strictObject({ id: confirmedId });
const toAdd = z.strictObject({
  id: z.string().min(1).max(128),
  version: z.string().min(1).max(64),
  offerId: confirmedId.optional(),
});

const grant = z.strictObject({
  permission: z.string().min(1).max(256),
  granted: z.boolean(),
});

function appIdOf(requestParams: unknown) {
  const parsed = appParams.safeParse(requestParams);
  if (!parsed.success) {
    throw new ActionCallError("not_found");
  }
  return parsed.data.appId;
}

export function registerAppRoutes(
  app: FastifyInstance,
  options: {
    host: AppHost;
    available: AvailableApps;
    adding: AppAdding;
    removing: AppRemoving;
    deleting: AppDeleting;
    offers: HardwareOffers;
    gate: Gate;
    authenticate: Auth["authenticate"];
    // The listener these routes answer on, which a token's client must have
    // paired on.
    transport: ClientTransport;
    // The language a typed request is in: the speech language of the
    // person who typed it, or of the home on a shared device.
    language: (principal: Principal) => Language;
    // Whether a model source is one of the home's, by its id.
    isModelSource: (id: string) => boolean;
    // The language a client gets apps' words in.
    screenLanguage: (principal: Principal | null) => Language;
    startedAfterUpdate: boolean;
  },
) {
  const { host, available, adding, removing, deleting, offers, gate } = options;

  function checkClient(authorization: string | undefined, clientId: string) {
    const token = bearerToken(authorization);
    const current = token
      ? options.authenticate(token, { transport: options.transport })
      : undefined;
    if (current?.scope !== "full" || current.client.id !== clientId) {
      throw new AuthError("invalid_client_token");
    }
  }

  // The installed apps as a client sees them. The origin stays the core's.
  const infos = (language: Language): AppInfo[] =>
    host.list(language).map(({ origin: _origin, ...info }) => info);

  app.get("/api/apps/updating", async (request) => {
    gate.admit(request.principal!, { tier: "read" });
    return { progress: host.updateProgress() };
  });

  // Which apps the home has is household information, for every client. The
  // core serves before its apps' packages are staged, which takes a while
  // after an update: until they are installed it refuses, since an empty
  // list would say the home has none, and a client asks again.
  app.get("/api/apps", async (request, reply) => {
    gate.admit(request.principal!, { tier: "read" });
    if (!host.hasInstalled()) {
      return reply.code(503).send({
        error: "unavailable",
        ...(options.startedAfterUpdate && { afterUpdate: true }),
      });
    }
    const language = options.screenLanguage(request.principal);
    const byName = compare(language);
    return infos(language).sort((a, b) => byName(a.name, b.name));
  });

  // Which apps the home could add is household information too.
  app.get("/api/apps/available", async (request): Promise<AvailableApp[]> => {
    gate.admit(request.principal!, { tier: "read" });
    return available.list(options.screenLanguage(request.principal));
  });

  // Adding one is the household's to choose, like its grants, on every
  // client. Return its current state so the client can show it immediately.
  app.post("/api/apps/add", async (request): Promise<AppInfo> => {
    const parsed = toAdd.safeParse(request.body);
    if (!parsed.success) throw new ActionCallError("invalid_request");
    const { id, version, offerId } = parsed.data;
    const added = await adding.add(request.principal!, id, version, offerId);
    return host.info(id, options.screenLanguage(request.principal)) ?? added;
  });

  // What removing it takes, which its dialog names first.
  app.get("/api/apps/:appId/removal", async (request): Promise<AppRemoval> => {
    gate.admit(request.principal!, { tier: "read" });
    return removing.removal(appIdOf(request.params));
  });

  // Removing it is the household's to choose, like adding it. Every client
  // hears it's gone as it is.
  app.post("/api/apps/:appId/remove", async (request) => {
    await removing.remove(request.principal!, appIdOf(request.params));
    return {};
  });

  // A Zigbee stick plugged in offers its app on every client, and an answer
  // on any of them ends it: Add through POST /api/apps/add, no here.
  app.get(
    "/api/hardware/offer",
    async (request): Promise<{ offer: HardwareOffer | null }> => {
      gate.admit(request.principal!, { tier: "read" });
      return { offer: offers.current() };
    },
  );

  app.post("/api/hardware/offer/dismiss", async (request) => {
    const named = confirmation.safeParse(request.body);
    if (!named.success) throw new ActionCallError("invalid_request");
    await offers.dismiss(request.principal!, named.data.id);
    return {};
  });

  // Deleting a removed app's data at once, rather than after its 30 days:
  // the household's to choose, like removing it.
  app.post("/api/apps/:appId/data/delete", async (request) => {
    await deleting.deleteNow(request.principal!, appIdOf(request.params));
    return {};
  });

  // What it is, asks for and brings, with its samples, in the client's
  // language: as public as the package it comes in.
  app.get(
    "/api/apps/:appId/manifest",
    async (request): Promise<ManifestInfo> => {
      gate.admit(request.principal!, { tier: "read" });
      const manifest = host.manifest(appIdOf(request.params));
      if (!manifest) {
        throw new ActionCallError("not_found");
      }
      return pickManifest(manifest, options.screenLanguage(request.principal));
    },
  );

  app.post("/api/apps/:appId/actions/:actionId", async (request, reply) => {
    const parsed = params.safeParse(request.params);
    if (!parsed.success) {
      throw new ActionCallError("not_found");
    }
    const output = await host.call({
      caller: request.principal!,
      appId: parsed.data.appId,
      actionId: parsed.data.actionId,
      input: request.body === undefined ? {} : request.body,
    });
    // An output may be any JSON value, a bare string included.
    return reply
      .type("application/json; charset=utf-8")
      .send(JSON.stringify(output ?? null));
  });

  // Someone's typed request, for Sanctum's Assistant: a person's or a shared
  // device's, never an AI agent's or a widget's. It answers at once with the
  // request's id and its thread's; what happens to it after, its reply
  // included, goes to every screen over /api/live.
  app.post("/api/assistant/ask", async (request) => {
    const principal = request.principal!;
    if (principal.scope !== "full") {
      throw new ActionCallError("forbidden");
    }
    const parsed = askBody.safeParse(request.body);
    if (!parsed.success) {
      throw new ActionCallError("invalid_request");
    }
    const { source } = parsed.data;
    if (source !== undefined && !options.isModelSource(source)) {
      throw new ActionCallError("not_found");
    }
    const actor = gate.admit(principal, { tier: "write" });
    if (actor.kind !== "user" && actor.kind !== "client") {
      throw new ActionCallError("forbidden");
    }
    const authorization = request.headers.authorization;
    const check = () => checkClient(authorization, principal.client.id);
    check();
    const started = host.startRequest({
      actor,
      key: principal.client.id,
      thread: parsed.data.thread,
      who: { personId: principal.person?.id, clientId: principal.client.id },
      asked: {
        text: parsed.data.text,
        language: options.language(principal),
        how: "typed",
        room: null,
        from: { kind: "client", name: principal.client.name },
        ...(source === undefined ? {} : { source }),
      },
      check,
    });
    // How it ends goes out as its events.
    started.reply.catch(() => undefined);
    return { request: started.request, thread: started.thread };
  });

  // Stops a request under way, from any screen, as its conversation is the
  // household's: what it already sent to a device stays sent. It answers
  // whether the request was still running.
  app.post("/api/assistant/stop", async (request) => {
    const principal = request.principal!;
    if (principal.scope !== "full") {
      throw new ActionCallError("forbidden");
    }
    const parsed = stopBody.safeParse(request.body);
    if (!parsed.success) {
      throw new ActionCallError("invalid_request");
    }
    const actor = gate.admit(principal, { tier: "write" });
    if (actor.kind !== "user" && actor.kind !== "client") {
      throw new ActionCallError("forbidden");
    }
    checkClient(request.headers.authorization, principal.client.id);
    return { stopped: host.stopRequest(parsed.data.request) };
  });

  // The household's conversations, which the Assistant keeps: every screen
  // lists, reads, archives and deletes them, the same for everyone, through
  // its actions, which no AI agent is offered. Whoever asks must be a
  // person's or a shared device's screen, as for a request.
  function assistantCaller(request: {
    principal?: Principal | null;
    headers: { authorization?: string };
  }) {
    const principal = request.principal!;
    if (principal.scope !== "full") throw new ActionCallError("forbidden");
    checkClient(request.headers.authorization, principal.client.id);
    return principal;
  }

  const callAssistant = (
    caller: Principal,
    actionId: string,
    input: Record<string, unknown>,
  ) =>
    host.call({ caller, appId: assistantAppId, actionId, input }) as Promise<
      Record<string, unknown>
    >;

  app.get("/api/assistant/threads", async (request) => {
    const caller = assistantCaller(request);
    const parsed = threadsQuery.safeParse(request.query);
    if (!parsed.success) throw new ActionCallError("invalid_request");
    const { archived, after } = parsed.data;
    const listed = await callAssistant(caller, "assistant.threads", {
      archived: archived === "true",
      ...(after ? { after } : {}),
    });
    const threads = (listed.threads ?? []) as { id: string }[];
    return {
      ...listed,
      threads: threads.map((each) => ({
        ...each,
        running: host.threadRunning(each.id),
      })),
    };
  });

  app.get("/api/assistant/threads/:thread", async (request) => {
    const caller = assistantCaller(request);
    const id = thread.safeParse(
      (request.params as { thread?: unknown }).thread,
    );
    const parsed = threadQuery.safeParse(request.query);
    if (!id.success) throw new ActionCallError("not_found");
    if (!parsed.success) throw new ActionCallError("invalid_request");
    const read = await callAssistant(caller, "assistant.thread", {
      thread: id.data,
      ...parsed.data,
    });
    return {
      ...read,
      request: host.threadRequest(id.data),
      thread: {
        ...(read.thread as object),
        running: host.threadRunning(id.data),
      },
    };
  });

  app.post("/api/assistant/threads/archive", async (request) => {
    const caller = assistantCaller(request);
    const parsed = archiveBody.safeParse(request.body);
    if (!parsed.success) throw new ActionCallError("invalid_request");
    return callAssistant(caller, "assistant.archiveThread", parsed.data);
  });

  app.post("/api/assistant/threads/delete", async (request) => {
    const caller = assistantCaller(request);
    const parsed = threadBody.safeParse(request.body);
    if (!parsed.success) throw new ActionCallError("invalid_request");
    return callAssistant(caller, "assistant.deleteThread", parsed.data);
  });

  app.post("/api/assistant/threads/delete-all", async (request) => {
    const caller = assistantCaller(request);
    if (
      request.body !== undefined &&
      !z.strictObject({}).safeParse(request.body).success
    ) {
      throw new ActionCallError("invalid_request");
    }
    return callAssistant(caller, "assistant.deleteThreads", {});
  });

  // An app's settings are the household's preferences: every client reads
  // and changes them (settings.ts).
  app.get(
    "/api/apps/:appId/settings",
    async (request): Promise<AppSettings> => {
      gate.admit(request.principal!, { tier: "read" });
      return host.settings(appIdOf(request.params));
    },
  );

  app.post(
    "/api/apps/:appId/settings/update",
    async (request): Promise<AppSettings> =>
      host.updateSettings({
        principal: request.principal!,
        appId: appIdOf(request.params),
        changes: request.body,
      }),
  );

  // Turning an app off or on, as its settings do.
  app.post("/api/apps/:appId/off", async (request): Promise<AppInfo> => {
    const appId = appIdOf(request.params);
    const parsed = turnOff.safeParse(request.body);
    if (!parsed.success) {
      throw new ActionCallError("invalid_request");
    }
    host.setOff({ principal: request.principal!, appId, ...parsed.data });
    return infos(options.screenLanguage(request.principal)).find(
      (info) => info.id === appId,
    )!;
  });

  // An app its supervisor gave up on, started again by someone.
  app.post("/api/apps/:appId/restart", async (request): Promise<AppInfo> => {
    const appId = appIdOf(request.params);
    host.restart({ principal: request.principal!, appId });
    return infos(options.screenLanguage(request.principal)).find(
      (info) => info.id === appId,
    )!;
  });

  // How it's running, which its settings ask for while they're open.
  app.get(
    "/api/apps/:appId/running",
    async (request): Promise<{ running: AppRunning | null }> => {
      gate.admit(request.principal!, { tier: "read" });
      return { running: await host.running(appIdOf(request.params)) };
    },
  );

  // Going back from its last update, which its settings offer while they can.
  app.get(
    "/api/apps/:appId/go-back",
    async (request): Promise<{ to: AppGoBack | null }> => {
      gate.admit(request.principal!, { tier: "read" });
      const appId = appIdOf(request.params);
      return { to: await host.goBackOption(appId).catch(() => null) };
    },
  );

  // What it says next arrives as it changes, as any app's does.
  app.post("/api/apps/:appId/go-back", async (request) => {
    const confirmed = confirmation.safeParse(request.body);
    if (!confirmed.success) throw new ActionCallError("invalid_request");
    await host.goBack({
      principal: request.principal!,
      appId: appIdOf(request.params),
      copyId: confirmed.data.id,
    });
    return {};
  });

  // A newer version that waits for what it newly needs, as its Review sheet
  // showed it. What it says next arrives as it changes.
  app.post("/api/apps/:appId/update/allow", async (request) => {
    const named = confirmation.safeParse(request.body);
    if (!named.success) throw new ActionCallError("invalid_request");
    await host.allowUpdate({
      principal: request.principal!,
      appId: appIdOf(request.params),
      id: named.data.id,
    });
    return {};
  });

  // Like its settings, an app's grants are the household's to choose, on
  // every client (grants.ts).
  app.post(
    "/api/apps/:appId/permissions/update",
    async (request): Promise<AppInfo> => {
      const appId = appIdOf(request.params);
      const parsed = grant.safeParse(request.body);
      if (!parsed.success) {
        throw new ActionCallError("invalid_request");
      }
      await host.setPermission({
        principal: request.principal!,
        appId,
        ...parsed.data,
      });
      return infos(options.screenLanguage(request.principal)).find(
        (info) => info.id === appId,
      )!;
    },
  );
}
