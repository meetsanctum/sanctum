import {
  pickAsking,
  type AddResult,
  type AttemptEnded,
  type CapabilityInfo,
  type DeviceAsking,
  type DeviceInfo,
  type Language,
  type LightsResult,
  type PairingInfo,
  type PressCapture,
  type ProbeResult,
} from "@meetsanctum/app-sdk";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { Activity } from "../activity/activity.js";
import { ActionCallError } from "../app-host/errors.js";
import type { Gate, Rule } from "../app-host/gate.js";
import {
  commandFromPage,
  devicesForPage,
  deviceViewForPage,
} from "../app-host/page-requests.js";
import { changedBy } from "../auth/callers.js";
import type { Principal } from "../auth/clients.js";
import { refuseTurningOffWhatIsAlwaysOn } from "./app-commands.js";
import type { Devices } from "./devices.js";
import { removalRule } from "./removal.js";
import type { Cycles } from "./cycles.js";
import { firmwareRules, type Firmware } from "./firmware.js";
import { addRule, type CancelAddResult, type Found } from "./found.js";
import { repairRule, type Problems } from "./problems.js";
import type { Lights } from "./lights.js";
import type { RepairDone } from "./asking.js";
import { pairingRules, type Pairing } from "./pairing.js";
import type { Presses } from "./presses.js";

// Devices' client routes. A command goes through the permission gate like an
// app's action, as the person or shared client behind the request. Every
// client sees, controls and manages every device, shared ones too: adding
// them, with the gate's tiers, and removing them. A room's and Lights'
// button switch a place's lights together (lights.ts). A client captures a
// remote's presses while someone picks one, as they change workflows, for an
// app's page or its own, and only it stops that capture (presses.ts). Every
// client checks for firmware updates, starts and stops them, and checks a
// device's connection (firmware.ts). Every client adds the devices drivers
// found, which GET /api/devices/pairing lists (found.ts). Every client sets
// when a washing machine, a dryer or a dishwasher counts as running and as
// finished (cycles.ts).
//
//   GET  /api/devices                DeviceInfo[] the caller may see
//   POST /api/devices/command        { device, capability, command } → CapabilityInfo
//   POST /api/devices/lights         { place, to } or { place, set } → LightsResult
//   POST /api/devices/update         { id, name?, roomId? } → DeviceInfo
//   POST /api/devices/cycle-settings { id, startWatts?, finishWatts?, finishForMs? } → DeviceInfo
//   POST /api/devices/remove         { id, force? } → { id }
//   GET  /api/devices/pairing        PairingInfo
//   POST /api/devices/pairing/open   { seconds?, drivers? } → PairingInfo & { since }
//   POST /api/devices/pairing/close  PairingInfo
//   POST /api/devices/capture/start  { device } → PressCapture
//   POST /api/devices/capture/stop   { id }
//   POST /api/devices/firmware/check { id } → DeviceInfo
//   POST /api/devices/firmware/update { id } → DeviceInfo
//   POST /api/devices/firmware/stop  { id } → DeviceInfo
//   POST /api/devices/probe          { id } → ProbeResult
//   POST /api/devices/identify       { id } → {}
//   POST /api/devices/repair         { id, answers, attempt? } → RepairResult
//                                    { id, attempt, step, answers | again } → RepairResult
//   POST /api/devices/repair/cancel  { id, attempt } → AttemptEnded
//   POST /api/devices/add            { driver, key, answers, attempt? } → AddResult
//                                    { driver, key, attempt, step, answers | again } → AddResult
//   POST /api/devices/add/cancel     { driver, key, attempt } → AddResult

// Where a repair got to, with what it asks in the client's language.
type ShownRepair = RepairDone | DeviceAsking | AttemptEnded;

export function registerDeviceRoutes(
  app: FastifyInstance,
  options: {
    devices: Devices;
    lights: Lights;
    pairing: Pairing;
    presses: Presses;
    firmware: Firmware;
    cycles: Pick<Cycles, "setSettings">;
    problems: Problems;
    found: Found;
    gate: Gate;
    activity: Activity;
    // The language a client gets devices' problems, and what adding and
    // repairing ask, in.
    language: (principal: Principal | null) => Language;
  },
) {
  const { devices, pairing, gate, language } = options;
  const record = options.activity.for("devices");
  const shownTo = (request: FastifyRequest, device: DeviceInfo) =>
    devices.shownIn(device, language(request.principal));

  // The actor for one of these calls. A refusal goes to the activity log
  // with the person and client behind it.
  function admitted(principal: Principal, rule: Rule, action: string) {
    const who = {
      personId: principal.person?.id,
      clientId: principal.client.id,
    };
    try {
      return { actor: gate.admit(principal, rule), who };
    } catch (error) {
      if (error instanceof ActionCallError) {
        record({ action, outcome: "refused", reason: error.code, ...who });
      }
      throw error;
    }
  }

  app.get("/api/devices", async (request): Promise<DeviceInfo[]> => {
    gate.admit(request.principal!, { tier: "read" });
    const language = options.language(request.principal);
    return devicesForPage(request, devices.list()).map((device) =>
      devices.shownIn(device, language),
    );
  });

  app.post("/api/devices/command", async (request): Promise<CapabilityInfo> => {
    const view = deviceViewForPage(request);
    // From an app's page, only a kind its app controls, and nothing that
    // stays on turned off unless the page is its driver's.
    if (request.pageApp) {
      const { device, capability, command } = (request.body ?? {}) as {
        device?: unknown;
        capability?: unknown;
        command?: unknown;
      };
      try {
        const target =
          typeof device === "string" ? devices.get(device, view) : null;
        const part = target?.capabilities.find(
          (each) => each.id === capability,
        );
        commandFromPage(request, part?.kind);
        if (target && part) {
          refuseTurningOffWhatIsAlwaysOn(
            request.pageApp.app,
            target,
            part,
            command,
          );
        }
      } catch (error) {
        if (error instanceof ActionCallError) {
          record({
            action: "device.command",
            outcome: "refused",
            reason: error.code,
            ...changedBy(request.principal!),
            app: request.pageApp.app,
            subjectId: typeof device === "string" ? device : undefined,
          });
        }
        throw error;
      }
    }
    return devices.commandFor(
      request.principal!,
      request.body,
      undefined,
      view,
    );
  });

  app.post("/api/devices/lights", async (request): Promise<LightsResult> => {
    // From an app's page, only while its app controls lights.
    commandFromPage(request, "light");
    return options.lights.switchFor(request.principal!, request.body);
  });

  app.post("/api/devices/update", async (request): Promise<DeviceInfo> =>
    shownTo(
      request,
      devices.update(changedBy(request.principal!), request.body),
    ),
  );

  app.post(
    "/api/devices/cycle-settings",
    async (request): Promise<DeviceInfo> =>
      shownTo(
        request,
        options.cycles.setSettings(changedBy(request.principal!), request.body),
      ),
  );

  app.post("/api/devices/remove", async (request) => {
    const { actor, who } = admitted(
      request.principal!,
      removalRule,
      "device.remove",
    );
    await devices.remove(actor, who, request.body);
    return { id: (request.body as { id: string }).id };
  });

  app.post(
    "/api/devices/capture/start",
    async (request): Promise<PressCapture> =>
      // A page's capture is its app's, named in the request's header.
      options.presses.capture(
        request.body,
        request.principal!.client.id,
        request.pageApp?.app ?? null,
      ),
  );

  app.post("/api/devices/capture/stop", async (request, reply) => {
    options.presses.stopCapture(
      request.body,
      request.principal!.client.id,
      request.pageApp?.app ?? null,
    );
    return reply.code(204).send();
  });

  for (const hook of ["check", "update", "stop"] as const) {
    app.post(
      `/api/devices/firmware/${hook}`,
      async (request): Promise<DeviceInfo> => {
        const { actor, who } = admitted(
          request.principal!,
          firmwareRules[hook],
          `device.firmware.${hook}`,
        );
        return shownTo(
          request,
          await options.firmware[hook](actor, who, request.body),
        );
      },
    );
  }

  app.post("/api/devices/identify", async (request) => {
    const { actor, who } = admitted(
      request.principal!,
      firmwareRules.identify,
      "device.identify",
    );
    await options.firmware.identify(actor, who, request.body);
    return {};
  });

  app.post("/api/devices/probe", async (request): Promise<ProbeResult> => {
    const { actor, who } = admitted(
      request.principal!,
      firmwareRules.probe,
      "device.probe",
    );
    return options.firmware.probe(actor, who, request.body);
  });

  // Answers go in the body, never the address, and reach only the driver.
  app.post("/api/devices/repair", async (request): Promise<ShownRepair> => {
    const { actor, who } = admitted(
      request.principal!,
      repairRule,
      "device.repair",
    );
    const result = await options.problems.repair(actor, who, request.body);
    if ("repaired" in result) {
      return { repaired: shownTo(request, result.repaired) };
    }
    return "asks" in result
      ? pickAsking(result, language(request.principal))
      : result;
  });

  // Answers go in the body, never the address, and reach only the driver.
  app.post("/api/devices/add", async (request): Promise<AddResult> => {
    const { actor, who } = admitted(request.principal!, addRule, "device.add");
    const result = await options.found.add(
      actor,
      who,
      request.body,
      request.protocol === "https",
    );
    if ("added" in result) return { added: shownTo(request, result.added) };
    return "asks" in result
      ? pickAsking(result, language(request.principal))
      : result;
  });

  // Ends the client's attempt, as its card's Cancel or closing does.
  app.post(
    "/api/devices/add/cancel",
    async (request): Promise<CancelAddResult> => {
      const { actor, who } = admitted(
        request.principal!,
        addRule,
        "device.add",
      );
      return options.found.cancel(actor, who, request.body);
    },
  );

  app.post(
    "/api/devices/repair/cancel",
    async (request): Promise<AttemptEnded> => {
      const { actor, who } = admitted(
        request.principal!,
        repairRule,
        "device.repair",
      );
      return options.problems.cancel(actor, who, request.body);
    },
  );

  app.get("/api/devices/pairing", async (request): Promise<PairingInfo> => {
    gate.admit(request.principal!, pairingRules.read);
    return pairing.info(language(request.principal));
  });

  app.post("/api/devices/pairing/open", async (request) => {
    const { actor, who } = admitted(
      request.principal!,
      pairingRules.change,
      "pairing.open",
    );
    return pairing.open(actor, who, request.body, language(request.principal));
  });

  app.post(
    "/api/devices/pairing/close",
    async (request): Promise<PairingInfo> => {
      const { actor, who } = admitted(
        request.principal!,
        pairingRules.change,
        "pairing.close",
      );
      return pairing.close(actor, who, language(request.principal));
    },
  );
}
