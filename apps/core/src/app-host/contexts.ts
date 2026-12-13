import {
  createAppContext,
  createRequestContext,
  shownProblem,
  shownQuestions,
  shownRefusals,
  type Actor,
  type AppContext,
  type CoreCalls,
  type RequestContext,
  type RequestReply,
  type RequestStep,
  type HostResources,
  type ModelSourceShown,
  type Language,
} from "@meetsanctum/app-sdk";
import type { AppStorage } from "@meetsanctum/app-sdk/storage";
import { randomUUID } from "node:crypto";

import type { History } from "../history/history.js";
import type { Devices } from "../devices/devices.js";
import type { Firmware } from "../devices/firmware.js";
import type { Found } from "../devices/found.js";
import type { Problems } from "../devices/problems.js";
import type { Pairing } from "../devices/pairing.js";
import type { Presses } from "../devices/presses.js";
import type { Entities } from "../entities/entities.js";
import type { AgentsCanUse } from "../agents/can-use.js";
import type { People } from "../people/people.js";
import type { Outside } from "../outside/outside.js";
import type { PlacesModule } from "../places/places.js";
import { createCoreCalls } from "./calls.js";
import { issuesText } from "./validation-issues.js";
import type { EventsForApps } from "./events-for-apps.js";
import { ActionCallError } from "./errors.js";
import type { EmittedEvent, JobCalls, KeptWorkflowCalls } from "./app-work.js";
import type { InstalledApp } from "./installed.js";
import type { NetFetch } from "./net.js";
import type { AppSettingsStore } from "./settings.js";
import type { Blobs } from "../blobs/blobs.js";
import type { Listening } from "../speech/listening.js";
import type { AppSecrets } from "./secrets.js";
import type { ReadSnapshot } from "./snapshot.js";
import type { AssistantCalls, TurnOpener } from "../agents/assistants.js";
import type { Turn } from "../models/turns.js";

// What each call of an app's code gets from the core: a context acting as
// `actor`, with the calls its permissions allow (calls.ts), and the checks on
// what it emits.

// Where a running app's start context keeps its handlers for the core's
// events, and how it follows one.
export type Following = ReturnType<EventsForApps["start"]>;

type CallStorage = ReturnType<AppStorage["call"]>;
export type ToolRecorder = NonNullable<
  Parameters<typeof createCoreCalls>[0]["recordTool"]
>;
type RequestScope = { readonly ended: boolean; query?: never };
type ContextOptions = {
  held?: EmittedEvent[];
  following?: Following;
  snapshot?: ReadSnapshot;
  withinMs?: number;
  turn?: Turn;
  // A request's: how its reply reaches whoever asked, how its tool calls
  // are kept for the next requests where it was asked, and who opened it
  // when that isn't the actor, as a smart speaker never is.
  reply?: (reply: RequestReply) => void;
  // What it does so far, for every screen showing it.
  progress?: (steps: RequestStep[]) => void;
  recordTool?: ToolRecorder;
  onActing?: () => void;
  opener?: TurnOpener;
  // The request's language, which its tools name switches and pages in.
  language?: Language;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function createAppContexts(options: {
  people: Pick<People, "list">;
  places: Pick<PlacesModule, "list" | "location" | "clock" | "setLanguage">;
  devices: Devices;
  deviceHistory?: Pick<History, "statistics">;
  outside?: Pick<Outside, "temperature" | "history">;
  entities: Entities;
  presses: () => Pick<Presses, "press" | "released">;
  firmware: () => Pick<Firmware, "report">;
  problems: () => Pick<Problems, "report">;
  found: () => Pick<Found, "report">;
  onEvent?: (event: EmittedEvent) => void;
  jobs?: JobCalls;
  workflows?: KeptWorkflowCalls;
  settings: AppSettingsStore;
  net: NetFetch;
  pairing: () => Pick<Pairing, "joining">;
  secrets: AppSecrets;
  blobs: Blobs;
  listening?: Listening;
  isInstalled: (entry: InstalledApp) => boolean;
  agents: Pick<AgentsCanUse, "areaOn" | "canUse" | "readableDeviceKinds">;
  // The home's AI model in use, as apps see it.
  modelSource: () => ModelSourceShown | null;
  // The tools an assistant app calls within its turns.
  assistant: AssistantCalls;
  // What the machine Sanctum runs on has now.
  host: () => Promise<HostResources>;
  log: (message: string) => void;
  now: () => Date;
  // Whether someone turned an app off: other apps don't read what it brought.
  isOff: (appId: string) => boolean;
}) {
  const { log, now } = options;
  // The core's calls behind each context, which an app apart's calls back are
  // tied to by the id of the call they came with.
  const cores = new WeakMap<RequestContext, CoreCalls>();
  const deadlines = new WeakMap<RequestContext, number>();

  const withoutThoseOff = (entities: Entities): Entities => ({
    ...entities,
    list: (filter) =>
      entities.list(filter).filter((entity) => !options.isOff(entity.app)),
  });

  // An app's settings as it reads them. Its schema is app code too, and a
  // schema that throws answers nothing.
  function settingsOf(entry: InstalledApp) {
    try {
      return options.settings.of(entry.manifest.id, entry.manifest.settings);
    } catch (error) {
      log(`apps: ${entry.app.id}'s settings failed (${message(error)})`);
      throw new ActionCallError("app_failed");
    }
  }

  // Checks an event an app emits against its declared schema, as the core
  // hands it on.
  function emitted(entry: InstalledApp, input: unknown): EmittedEvent {
    const { event: id, payload } = (input ?? {}) as {
      event?: unknown;
      payload?: unknown;
    };
    const check =
      typeof id === "string" ? entry.contract.events.get(id) : undefined;
    if (!check) {
      throw new Error(`${entry.app.id} has no event ${String(id)}`);
    }
    const checked = check(payload);
    if (!checked.success) {
      throw new Error(
        `${String(id)}'s payload does not fit its schema: ${issuesText(checked.issues)}`,
      );
    }
    return {
      id: randomUUID(),
      app: entry.app.id,
      event: String(id),
      payload: checked.data,
      at: now(),
    };
  }

  function deliver(events: readonly EmittedEvent[]) {
    for (const event of events) {
      try {
        options.onEvent?.(event);
      } catch (error) {
        log(`apps: ${event.event} was not handed on (${message(error)})`);
      }
    }
  }

  // A context for app code, acting as `actor`, with the calls into the
  // core that its permissions allow (calls.ts). Events emitted through it
  // wait in `held` when given, for an action call that has yet to succeed,
  // and go out at once otherwise. Only the start context is `following`
  // the core's events, and an app apart's reads from a `snapshot` meanwhile.
  // An action's call that opened a `turn` may ask the home's AI model.
  function contextFor(
    entry: InstalledApp,
    actor: Actor,
    scope: CallStorage,
    options?: ContextOptions,
  ): AppContext;
  function contextFor(
    entry: InstalledApp,
    actor: Actor,
    scope: RequestScope,
    options: ContextOptions,
  ): RequestContext;
  function contextFor(
    entry: InstalledApp,
    actor: Actor,
    scope: CallStorage | RequestScope,
    {
      held,
      following,
      snapshot,
      withinMs,
      turn,
      reply,
      progress,
      recordTool,
      onActing,
      opener,
      language,
    }: ContextOptions = {},
  ) {
    const appId = entry.app.id;
    const core = createCoreCalls({
      appId,
      actor,
      protocol: entry.manifest.protocol,
      permissions: () => entry.granted,
      permissionsRevision: () => entry.grantsRevision,
      query:
        scope.query ??
        (async () => {
          throw new Error("App data goes through actions");
        }),
      ended: () => scope.ended,
      services: entry.services,
      claims: () => entry.updating?.claims,
      people: snapshot?.people ?? options.people,
      places: snapshot?.places ?? options.places,
      devices: snapshot?.devices ?? options.devices,
      get deviceHistory() {
        return snapshot?.active ? undefined : options.deviceHistory;
      },
      outside: options.outside && {
        temperature: () =>
          snapshot?.outside
            ? snapshot.outside.temperature()
            : options.outside!.temperature(),
        history: (query) => {
          if (snapshot?.active) throw new ActionCallError("forbidden");
          return options.outside!.history(query);
        },
      },
      presses: {
        press: (driver, press) => options.presses().press(driver, press),
        released: (driver, release) =>
          options.presses().released(driver, release),
      },
      firmware: {
        report: (driver, said) => options.firmware().report(driver, said),
      },
      // By what the version running declares.
      problems: {
        report: (said) =>
          options
            .problems()
            .report(appId, said, (id) =>
              shownProblem(entry.manifest.driver, id),
            ),
      },
      found: {
        report: (said) =>
          options.found().report(appId, said, {
            run: entry.runId,
            canAdd: entry.manifest.driver?.hooks.includes("add") === true,
            questionsOf: (ids) => shownQuestions(entry.manifest.driver, ids),
            later: entry.manifest.driver?.addLater ?? [],
            help: entry.manifest.driver?.addHelp ?? null,
            refusals: shownRefusals(entry.manifest.driver),
          }),
      },
      emit(input) {
        const event = emitted(entry, input);
        if (held) {
          held.push(event);
        } else {
          deliver([event]);
        }
      },
      follow: following?.follow,
      jobs: options.jobs,
      workflows: options.workflows,
      entities: withoutThoseOff(snapshot?.entities ?? options.entities),
      entityType: (typeId) => entry.contract.entityTypes.get(typeId),
      isTileType: (typeId) =>
        entry.manifest.provides.roomSections.some(
          (section) => section.entityType === typeId,
        ),
      settings: () => settingsOf(entry),
      net: options.net,
      watch: (permission) => entry.requests.watch(permission),
      pairing: options.pairing,
      secrets: options.secrets,
      blobs: () => (options.isInstalled(entry) ? options.blobs : undefined),
      ...(options.listening ? { listening: options.listening } : {}),
      agents: options.agents,
      models: { source: options.modelSource, ...(turn ? { turn } : {}) },
      assistant: options.assistant,
      ...(reply ? { reply } : {}),
      ...(progress ? { progress } : {}),
      ...(recordTool ? { recordTool } : {}),
      ...(onActing ? { onActing } : {}),
      ...(opener ? { opener } : {}),
      ...(language ? { language } : {}),
      host: options.host,
      log: (text) => log(`${appId}: ${text}`),
    });
    const createContext = scope.query ? createAppContext : createRequestContext;
    const ctx = createContext({
      appId,
      actor,
      // Its own schemas are on its side of the socket.
      handlers: following?.handlers,
      core,
    });
    cores.set(ctx, core);
    if (withinMs !== undefined) deadlines.set(ctx, Date.now() + withinMs);
    return ctx;
  }

  return {
    settingsOf,
    deliver,
    contextFor,
    coreOf: (ctx: RequestContext) => cores.get(ctx)!,
    timeLeft(ctx: RequestContext) {
      const deadline = deadlines.get(ctx);
      return deadline === undefined
        ? undefined
        : Math.max(1, deadline - Date.now());
    },
  };
}

export type AppContexts = ReturnType<typeof createAppContexts>;
