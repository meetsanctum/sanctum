import { z } from "zod";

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
