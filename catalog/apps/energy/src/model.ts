import { z } from "zod";

const id = z.string().min(1).max(256);
const name = z.string().trim().min(1).max(64);
export const binding = z.object({
  device: id,
  capability: id,
  intervalMinutes: z.number().int().min(1).max(1440).nullable(),
});
export const setup = z.object({
  source: z.enum(["oil", "pump"]).nullable(),
  sourceName: name,
  distribution: z.enum(["floor", "radiators"]).nullable(),
  distributionName: name,
  flow: binding.nullable(),
  back: binding.nullable(),
  outside: z.union([z.enum(["weather", "none"]), binding]),
  tank: z.boolean(),
  battery: z.boolean(),
  tankName: name,
  capacity: z.number().int().min(1).max(1000000),
  reserve: z.number().int().min(0).max(999999),
  lead: z.number().int().min(1).max(90),
  currency: z.enum(["CHF", "EUR", "GBP", "USD"]),
  batteryName: name,
  batteryCapacity: z.number().positive().max(1000000),
  charge: z.number().min(0).max(100).nullable(),
});
export type Setup = z.infer<typeof setup>;

/**
 * A stored setup as the current shape. Setups saved before the oil tank and
 * the battery were tracked independently held one `storage` instead.
 */
export function stored(raw: Setup & { storage?: "tank" | "battery" | null }) {
  if (typeof raw.tank === "boolean") return raw;
  const { storage, ...rest } = raw;
  return { ...rest, tank: storage === "tank", battery: storage === "battery" };
}
export type Binding = z.infer<typeof binding>;

export const volume = z.discriminatedUnion("unit", [
  z.object({
    unit: z.literal("litres"),
    value: z.number().min(0).max(1000000),
  }),
  z.object({ unit: z.literal("percent"), value: z.number().min(0).max(100) }),
]);
export const entry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("reading"),
    date: z.iso.date(),
    level: volume,
    resolution: z.number().nonnegative().max(1000000),
    correction: z.boolean(),
    unitCost: z.number().nonnegative().max(10000).nullable(),
  }),
  z.object({
    kind: z.literal("delivery"),
    date: z.iso.date(),
    litres: z.number().int().positive().max(1000000),
    invoiceCents: z.number().int().positive().max(1e12),
  }),
]);
export type Entry = z.infer<typeof entry>;
export const change = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setup"), settings: setup }),
  z.object({ type: z.literal("record"), entry }),
]);
export type Change = z.infer<typeof change>;
export const sensor = binding.extend({
  name: z.string(),
  value: z.number().nullable(),
  at: z.string().nullable(),
  available: z.boolean(),
});
export type Sensor = z.infer<typeof sensor>;
export const point = z.object({ at: z.string(), value: z.number() });
export const snapshot = z.object({
  today: z.iso.date(),
  revision: z.number().int(),
  settings: setup,
  entries: z.array(entry),
  sensors: z.array(sensor),
  weatherHistory: z.array(point),
  weather: point.nullable(),
  canReadHistory: z.boolean(),
  canReadSensors: z.boolean(),
  canReadWeather: z.boolean(),
});
export type Snapshot = z.infer<typeof snapshot>;
