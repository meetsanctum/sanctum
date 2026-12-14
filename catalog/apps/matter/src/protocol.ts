import { createHash } from "node:crypto";
import type { DeviceRegistration } from "@meetsanctum/app-sdk";
import { z } from "zod";

// On/Off Plug-in Unit. The advertised device type may be omitted, so
// confirm it from the endpoint's Descriptor after the interview.
const plugType = 0x010a;
const advertised = z.object({
  instance_name: z.string().min(1).max(255),
  commissioning_mode: z.int(),
  long_discriminator: z.int().min(0).max(4095),
  device_type: z.number().optional(),
  device_name: z.string().optional(),
  vendor_id: z.number().optional(),
  product_id: z.number().optional(),
});
export type Candidate = z.infer<typeof advertised>;

export function candidates(value: unknown) {
  const found = new Map<string, Candidate>();
  const counts = new Map<number, number>();
  for (const item of z.array(z.unknown()).parse(value)) {
    const parsed = advertised.safeParse(item);
    if (!parsed.success) continue;
    const entry = parsed.data;
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          entry.instance_name,
          entry.long_discriminator,
          entry.vendor_id,
          entry.product_id,
        ]),
      )
      .digest("hex");
    found.set(key, entry);
  }
  for (const entry of found.values()) {
    const id = entry.long_discriminator;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const [key, entry] of found) {
    if (
      entry.commissioning_mode !== 2 ||
      (entry.device_type && entry.device_type !== plugType) ||
      counts.get(entry.long_discriminator)! > 1
    )
      found.delete(key);
  }
  return found;
}

export const manual = z.object({
  type: z.literal("manual"),
  short_discriminator: z.int().min(0).max(15),
  setup_pin_code: z.int().min(1).max(99999998),
});
// Only individual operational and local test nodes, never multicast groups.
export const nodeId = z
  .union([z.int().positive(), z.string().regex(/^[1-9]\d{0,19}$/)])
  .transform(String)
  .refine((id) => {
    const n = BigInt(id);
    return (
      n <= 0xffff_ffef_ffff_ffffn ||
      (n >= 0xffff_fffe_0000_0000n && n <= 0xffff_fffe_ffff_ffffn)
    );
  });
export const nodeData = z.object({
  node_id: nodeId,
  available: z.boolean(),
  is_bridge: z.boolean(),
  attributes: z.record(z.string(), z.unknown()),
});
export type NodeData = z.infer<typeof nodeData>;
export const inventory = z.array(nodeData);
export const update = z.tuple([nodeId, z.string(), z.unknown()]);

export function outlet(node: NodeData) {
  if (node.is_bridge) return;
  const endpoints: number[] = [];
  for (const [path, value] of Object.entries(node.attributes)) {
    const match = /^([1-9]\d{0,4})\/29\/0$/.exec(path);
    if (
      !match ||
      !Array.isArray(value) ||
      !value.some((entry) => entry?.[0] === plugType)
    )
      continue;
    const endpoint = Number(match[1]);
    if (
      endpoint <= 65534 &&
      typeof node.attributes[endpoint + "/6/0"] === "boolean"
    )
      endpoints.push(endpoint);
  }
  return endpoints.length === 1 ? endpoints[0] : undefined;
}

export function interview(node: NodeData) {
  if (node.is_bridge) return "unsupported";
  if (!node.available) return "incomplete";
  const endpoint = outlet(node);
  if (endpoint !== undefined) return endpoint;
  // Without the parts list and each endpoint's Descriptor, absence of a
  // supported endpoint does not establish that this device is incompatible.
  const parts = node.attributes["0/29/3"];
  if (!Array.isArray(parts)) return "incomplete";
  for (const part of parts) {
    if (!Number.isInteger(part) || part < 1 || part > 65534)
      return "incomplete";
    const types = node.attributes[part + "/29/0"];
    if (
      !Array.isArray(types) ||
      types.length === 0 ||
      types.some((entry) => !Number.isInteger(entry?.[0]))
    )
      return "incomplete";
    if (
      types.some((entry) => entry?.[0] === plugType) &&
      typeof node.attributes[part + "/6/0"] !== "boolean"
    )
      return "incomplete";
  }
  return "unsupported";
}

function label(raw: unknown) {
  return typeof raw === "string" ? raw.trim().slice(0, 120) || null : null;
}
export function registration(key: string, node: NodeData): DeviceRegistration {
  const model = label(node.attributes["0/40/3"]);
  const version = label(node.attributes["0/40/10"]);
  return {
    key,
    type: "plug",
    name: model ?? "Matter",
    manufacturer: label(node.attributes["0/40/1"]),
    model,
    capabilities: [{ id: "switch", kind: "switch" }],
    ...(version && { firmware: { version, updatable: false } }),
  };
}
