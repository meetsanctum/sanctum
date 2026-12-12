import { z } from "zod";
import { withTimeout } from "../app-host/errors.js";
import type { AppHost } from "../app-host/host.js";
import type { Principal } from "../auth/clients.js";

// Only a port the manager sees in its latest scan can be selected.
const adapter = z.enum(["deconz", "ember", "zstack", "zigate", "zboss"]);
const revision = z.string().length(64);
const path = z.string().min(1).max(512);
const baudRate = z.number().int().min(1200).max(1000000);
export const adapterChange = z.strictObject({
  revision,
  path,
  adapter,
  baudRate: baudRate.optional(),
  rtscts: z.boolean().optional(),
  replace: z.boolean(),
});
export const adapterSettings = z.object({
  revision,
  active: z.boolean(),
  chosen: z
    .object({
      path,
      label: z.string(),
      adapter: adapter.optional(),
      baudRate: baudRate.optional(),
      rtscts: z.boolean().optional(),
    })
    .nullable(),
  candidates: z.array(
    z.object({
      path,
      label: z.string(),
      adapter: adapter.nullable(),
      baudRate,
      rtscts: z.boolean(),
    }),
  ),
});
export type AdapterChange = z.infer<typeof adapterChange>;
export type AdapterManager = {
  zigbeeAdapter?: (
    change?: AdapterChange,
  ) => Promise<z.infer<typeof adapterSettings>>;
};

export type BridgeApps = Pick<AppHost, "call" | "manifest" | "list">;
const bridgeStatus = z.object({
  broker: z.enum(["connected", "disconnected", "connecting"]),
  bridge: z.enum(["online", "offline", "unknown"]),
  firmware: z.string().max(128).nullish(),
});

// A running service alone cannot tell whether the radio is online. Only
// ask the official app holding the service grant, through its read action.
// Keep the adapter controls reachable even when the bridge is unresponsive.
export async function withBridgeStatus(
  settings: z.infer<typeof adapterSettings>,
  apps: BridgeApps,
  caller: Principal,
) {
  if (!settings.active || !settings.chosen) return settings;
  const actionId = "zigbee.status";
  const app = apps
    .list()
    .find(
      (entry) =>
        entry.origin === "official" &&
        entry.state === "running" &&
        entry.permissions.includes("services:zigbee2mqtt") &&
        apps
          .manifest(entry.id)
          ?.actions.some(
            (action) => action.id === actionId && action.tier === "read",
          ),
    );
  if (!app) return settings;
  const result = await withTimeout(
    apps.call({ caller, appId: app.id, actionId, input: {} }),
    1000,
  ).catch(() => null);
  const parsed = bridgeStatus.safeParse(result);
  if (!parsed.success) return settings;
  const { broker, bridge, firmware } = parsed.data;
  if (broker === "disconnected" || bridge === "offline")
    return { ...settings, connection: "offline" };
  if (broker !== "connected" || bridge !== "online") return settings;
  return { ...settings, connection: "online", firmware: firmware ?? undefined };
}
