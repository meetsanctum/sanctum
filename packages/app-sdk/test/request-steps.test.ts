import { expect, it } from "vitest";

import { requestStepLimits, requestStepsSchema } from "../src/request-steps.js";

it.each([
  { kind: "thinking", state: "running" },
  { kind: "action", state: "done", does: "check", text: "Checked Moods" },
])("accepts optional bounded IDs for $kind steps", (step) => {
  for (const id of [undefined, 0, requestStepLimits.id]) {
    const steps = [{ ...step, ...(id === undefined ? {} : { id }) }];
    expect(requestStepsSchema.parse(steps)).toEqual(steps);
  }
  for (const id of [-1, 1.5, requestStepLimits.id + 1]) {
    expect(requestStepsSchema.safeParse([{ ...step, id }]).success).toBe(false);
  }
});
