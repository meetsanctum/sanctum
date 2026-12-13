import {
  aiAssistantPermission,
  picked,
  speechLanguage,
  type Language,
} from "@meetsanctum/app-sdk";
import { randomUUID } from "node:crypto";

import type { Activity } from "../activity/activity.js";
import type { ActivityViews } from "../activity/views.js";
import { ActionCallError } from "../app-host/errors.js";
import type { AppHost } from "../app-host/host.js";
import type { Auth } from "../auth/auth.js";
import type { CoreDatabase } from "../database.js";
import type { Devices } from "../devices/devices.js";
import type { Lights } from "../devices/lights.js";
import type { Entities } from "../entities/entities.js";
import type { History } from "../history/history.js";
import type { Outside } from "../outside/outside.js";
import type { PlacesModule } from "../places/places.js";
import {
  assistantOf,
  createAssistantCalls,
  type TurnOpener,
} from "./assistants.js";
import { createAgentsCanUse } from "./can-use.js";
import { createCoreTools } from "./core-tools.js";
import {
  createAgentCommandLimiter,
  createAgentLimiter,
  createLimitedLog,
  type AgentCommandLimits,
} from "./limits.js";
import { createAgentTools, type AgentTools } from "./tools.js";
import type { Speech } from "../speech/speech.js";

export function createAgentAccess(
  db: CoreDatabase,
  options: {
    activity: Activity;
    auth: Auth;
    apps: () => AppHost;
    tools: () => AgentTools;
    // The language agents get apps' names in, the home's.
    language: () => Language;
    commandLimits?: AgentCommandLimits;
    // One of the core's areas was switched on or off.
    onAreaChanged?: () => void;
    // Smart speakers someone asks: an assistant acts for one only while
    // its request lasts (speech/spoken.ts).
    speakers?: {
      actsFor(device: string): boolean;
      name(device: string): string | null;
    };
    now?: () => Date;
  },
) {
  const { activity, auth, apps, now } = options;
  const record = activity.for("agents");
  const canUse = createAgentsCanUse(db, {
    record,
    apps: () => apps().offers(),
    onRevoked: () => apps().revokeRequests("access"),
    onAreaChanged: options.onAreaChanged,
    now,
  });
  const ticks = now && (() => now().getTime());
  // Assistant apps have a separate home pool from MCP clients.
  const mcpCommands = createAgentCommandLimiter(options.commandLimits, ticks);
  const assistantCommands = createAgentCommandLimiter(
    options.commandLimits,
    ticks,
  );
  const logLimited = createLimitedLog({
    record,
    agentWho: activity.agentWho,
    now: ticks,
  });

  function canActFor(who: TurnOpener) {
    if (who.kind === "device") {
      return options.speakers?.actsFor(who.id) ?? false;
    }
    return auth.clients.canAddAgent({
      kind: who.kind === "user" ? "person" : "client",
      id: who.id,
    });
  }

  // A speaker's assistant acts only while its request lasts.
  function canUseAssistant(
    assistant: NonNullable<ReturnType<typeof assistantOf>>,
  ) {
    return (
      (apps().holds(assistant.appId)?.granted.includes(aiAssistantPermission) ??
        false) &&
      canActFor(assistant.who)
    );
  }

  activity.nameClients({
    name: (id) => {
      const assistant = assistantOf(id);
      const name = assistant && apps().manifest(assistant.appId)?.name;
      // Kept as it was, in English.
      return assistant
        ? name
          ? picked(name, "en")
          : null
        : auth.clients.name(id);
    },
    agentAdder: (id) => {
      const assistant = assistantOf(id);
      if (!assistant) return auth.agentAdder(id);
      const { who } = assistant;
      if (who.kind === "device") {
        return {
          kind: "speaker",
          id: who.id,
          name: options.speakers?.name(who.id) ?? null,
        };
      }
      return auth.named({
        kind: who.kind === "user" ? "person" : "client",
        id: who.id,
      });
    },
  });

  return {
    canUse,
    logLimited,
    isActive(id: string) {
      const assistant = assistantOf(id);
      return assistant
        ? apps().isRunning(assistant.appId) && canUseAssistant(assistant)
        : auth.clients.isActiveAgent(id);
    },
    checkAgentCommand(id: string, shouldCount = true) {
      const limiter = assistantOf(id) ? assistantCommands : mcpCommands;
      const refusal = limiter.takeCommand(id, shouldCount);
      if (!refusal) return;
      logLimited(id, refusal.limited);
      throw new ActionCallError("limited");
    },
    assistant: createAssistantCalls({
      tools: options.tools,
      appName: (appId) => {
        const name = apps().manifest(appId)?.name;
        return name && picked(name, options.language());
      },
      canActFor,
      limiter: createAgentLimiter(undefined, ticks),
      logLimited,
      duringCall: (callId, work) => activity.duringCall(callId, work),
      newCallId: randomUUID,
    }),
  };
}

/** The tools shared by MCP clients and assistant apps. */
export function assembleAgentTools(
  { canUse }: ReturnType<typeof createAgentAccess>,
  options: {
    apps: AppHost;
    places: PlacesModule;
    devices: Devices;
    lights: Lights;
    entities: Entities;
    activity: Activity;
    activityViews: ActivityViews;
    history: History;
    outside?: Pick<Outside, "temperature">;
    speech?: Speech;
    // The home's language, used for app names unless they label Settings
    // for a request in another language.
    language: () => Language;
    now?: () => Date;
  },
) {
  const {
    apps,
    places,
    devices,
    lights,
    entities,
    activity,
    activityViews,
    history,
    now,
  } = options;
  const readableDeviceKinds = () => canUse.readableDeviceKinds();
  const appName = (appId: string, language = options.language()) => {
    const name = apps.manifest(appId)?.name;
    return name && picked(name, language);
  };
  return createAgentTools({
    canUse: (language) => canUse.list(language),
    language: options.language,
    core: createCoreTools({
      readableDeviceKinds,
      appName,
      devices,
      lights,
      entities,
      activity,
      activityViews,
      history,
      outside: options.outside,
      now,
      record: activity.for("agents"),
      agentWho: activity.agentWho,
      speech: options.speech,
      language: () => speechLanguage(places.language()),
    }),
    readableDeviceKinds,
    places: () => places.list(),
    devices,
    entities,
    apps: {
      name: appName,
      action: apps.action,
      runner: apps.runner,
      recordRefusal: apps.recordAgentRefusal,
      call: apps.call,
    },
  });
}
