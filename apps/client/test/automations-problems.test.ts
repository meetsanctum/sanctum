import {
  workflowProblemText,
  type WorkflowProblemInfo,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

const names = {
  app: (id: string) => ({ "sanctum.moods": "Moods" })[id],
  device: (id: string) =>
    id === "lamp" ? { name: "Desk Lamp", kinds: ["light"] } : undefined,
};

type WithoutLocation<Problem> = Problem extends WorkflowProblemInfo
  ? Omit<Problem, "node" | "field">
  : never;
const text = (problem: WithoutLocation<WorkflowProblemInfo>) =>
  workflowProblemText({ node: "n", field: null, ...problem }, names);

describe("a workflow problem's line", () => {
  it("words the core's codes, naming what the home still has", () => {
    expect(text({ code: "device_cannot", device: "lamp" })).toBe(
      "Desk Lamp can't do this",
    );
    expect(text({ code: "device_cannot", device: "gone" })).toBe(
      "The device it names can't do this",
    );
    expect(text({ code: "named_removed", kind: "zone" })).toBe(
      "The zone it names was removed",
    );
    expect(text({ code: "named_removed", kind: "entity" })).toBe(
      "What it names was removed",
    );
    expect(text({ code: "no_path" })).toBe(
      "No card under When leads to one under Then",
    );
    expect(text({ code: "times_must_differ" })).toBe(
      "The two times must differ",
    );
  });

  it("words a value that doesn't fit by its issue and limit", () => {
    expect(text({ code: "config", issue: "too_small", limit: 1 })).toBe(
      "Use 1 or more",
    );
    expect(text({ code: "config", issue: "too_big", limit: 3600 })).toBe(
      "Use 3,600 or less",
    );
    expect(text({ code: "config", issue: "required" })).toBe(
      "This needs a value",
    );
    expect(text({ code: "config", issue: "invalid" })).toBe(
      "This value doesn't fit",
    );
  });

  it("keeps the exact cutoff and explains what it measures", () => {
    expect(text({ code: "config", issue: "too_small", limit: 0.0001 })).toBe(
      "Use 0.0001 or more",
    );
    expect(
      text({ code: "config", issue: "too_small", limit: 0, exclusive: true }),
    ).toBe("Use more than 0");
    expect(
      text({ code: "config", issue: "too_big", limit: 100, exclusive: true }),
    ).toBe("Use less than 100");
    expect(
      text({
        code: "config",
        issue: "too_small",
        limit: 2,
        unit: "characters",
      }),
    ).toBe("Use 2 characters or more");
    expect(
      text({ code: "config", issue: "too_big", limit: 1, unit: "items" }),
    ).toBe("Use 1 item or less");
  });

  it("explains what to change in a device command", () => {
    expect(
      text({
        code: "command_unfit",
        capabilityKind: "light",
        issue: "type",
        expected: "number",
      }),
    ).toBe("Use a number");
    expect(
      text({
        code: "command_unfit",
        capabilityKind: "light",
        issue: "too_big",
        limit: 100,
      }),
    ).toBe("Use 100 or less");
  });

  it("reads older responses and prefers known codes when both are present", () => {
    const legacy = { message: "The room is gone" };
    expect(text(legacy)).toBe("The room is gone");
    expect(text({ ...legacy, code: "named_removed", kind: "room" })).toBe(
      "The room it names was removed",
    );
  });

  it("names an app and the permission it lacks in Sanctum's words", () => {
    expect(
      text({
        code: "not_held",
        app: "sanctum.moods",
        permission: "devices.read:button",
      }),
    ).toBe("Moods doesn't have “See your remotes' presses”");
    expect(text({ code: "app_paused", app: "sanctum.example" })).toBe(
      "sanctum.example is paused",
    );
  });
});
