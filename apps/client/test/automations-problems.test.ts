import type { WorkflowProblem } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { problemText } from "../src/automations/problem-words";

const names = {
  app: (id: string) => ({ "sanctum.moods": "Moods" })[id],
  device: (id: string) =>
    id === "lamp" ? { name: "Desk Lamp", kinds: ["light"] } : undefined,
};

const at = { node: "n", field: null };
const text = (problem: Partial<WorkflowProblem>) =>
  problemText({ ...at, ...problem } as WorkflowProblem, names);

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

  it("names an app and the permission it lacks in Sanctum's words", () => {
    expect(
      text({
        code: "not_held",
        app: "sanctum.moods",
        permission: "devices.read:button",
      }),
    ).toBe("Moods doesn't have “See your remotes' presses”");
    expect(text({ code: "app_paused", app: "sanctum.other" })).toBe(
      "sanctum.other is paused",
    );
  });
});
