import { expect, it, vi } from "vitest";

import { createAssistantCalls } from "../src/agents/assistants.js";
import { createAgentLimiter } from "../src/agents/limits.js";

it("keeps app tools' read-only classification when listing them for an assistant", () => {
  const assistant = createAssistantCalls({
    tools: () => ({
      list: () => [
        {
          name: "sanctum_example_preview",
          description: "Reads a curve.",
          inputSchema: { type: "object" as const },
          annotations: { readOnlyHint: true },
        },
        {
          name: "sanctum_example_set",
          description: "Changes a setting.",
          inputSchema: { type: "object" as const },
          annotations: {},
        },
      ],
      call: vi.fn(),
    }),
    appName: () => "Assistant",
    canActFor: () => true,
    limiter: createAgentLimiter(),
    logLimited: vi.fn(),
    duringCall: (_id, work) => work(),
    newCallId: () => "call",
  });
  expect(
    assistant.list("sanctum.assistant", { kind: "user", id: "person" }),
  ).toEqual([
    {
      name: "sanctum_example_preview",
      description: "Reads a curve.",
      input: { type: "object" },
      readOnly: true,
    },
    {
      name: "sanctum_example_set",
      description: "Changes a setting.",
      input: { type: "object" },
    },
  ]);
});
