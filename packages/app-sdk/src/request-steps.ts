import { z } from "zod";

import { deviceCategories, type DeviceCategory } from "./device-categories.js";

// What the Assistant did for a request, step by step, as a screen lists it
// above the reply: each thing it changed or looked at, in the words of the
// request's language, and each time its AI model was working out what to
// do. A step names what it touched by a device's category or by the app
// whose work it was, so a screen can show that category's or app's icon,
// and, where it changed devices, each device's state before and after, as
// the devices answered. What the model thought is never in it: a thinking
// step says only how long it took.
//
// The Assistant sends the whole list again as it grows, so a screen shows
// it while the request runs, and gives the finished list with its reply.

/** What a step touched: devices of a category, or an app's own work. */
export type RequestStepIcon =
  { kind: "category"; category: DeviceCategory } | { kind: "app"; app: string };

/**
 * A device a step changed or tried to: its state before, where the step set
 * one, and after, or what went wrong, each in words such as "80 percent"
 * and "30 percent, warm white", or "didn't answer".
 */
export type RequestStepDevice = {
  name: string;
  before?: string;
  after: string;
  /** It didn't do what was asked. */
  failed?: true;
};

/** Under way, done, or done with something that didn't work. */
export const requestStepStates = ["running", "done", "failed"] as const;
export type RequestStepState = (typeof requestStepStates)[number];

/** One thing the Assistant did for a request. */
export type RequestStep =
  | {
      kind: "thinking";
      state: Exclude<RequestStepState, "failed">;
      /** How long it took, in whole seconds, once it's done. */
      seconds?: number;
    }
  | {
      kind: "action";
      /** Whether it changed something, or only looked. */
      does: "change" | "check";
      state: RequestStepState;
      /** What it did, such as "Turned off the Kitchen lights". */
      text: string;
      icon?: RequestStepIcon;
      devices?: RequestStepDevice[];
      /** Something changed, even when only failed devices are listed. */
      changed?: true;
    };

/** Bounds on a request's steps, their devices and text. */
export const requestStepLimits = { steps: 32, devices: 64, text: 200 };

const words = (max: number) => z.string().trim().min(1).max(max);

const categoryIds = deviceCategories.map(({ id }) => id) as [
  DeviceCategory,
  ...DeviceCategory[],
];

export const requestStepSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("thinking"),
    state: z.enum(["running", "done"]),
    seconds: z.number().int().min(0).max(3_600).optional(),
  }),
  z.strictObject({
    kind: z.literal("action"),
    does: z.enum(["change", "check"]),
    state: z.enum(requestStepStates),
    text: words(requestStepLimits.text),
    changed: z.literal(true).optional(),
    icon: z
      .discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("category"),
          category: z.enum(categoryIds),
        }),
        z.strictObject({ kind: z.literal("app"), app: words(128) }),
      ])
      .optional(),
    devices: z
      .array(
        z.strictObject({
          name: words(128),
          before: words(64).optional(),
          after: words(64),
          failed: z.literal(true).optional(),
        }),
      )
      .max(requestStepLimits.devices)
      .optional(),
  }),
]) satisfies z.ZodType<RequestStep>;

export const requestStepsSchema = z
  .array(requestStepSchema)
  .max(requestStepLimits.steps);
