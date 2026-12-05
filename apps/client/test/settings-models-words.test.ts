import { homeClock } from "@meetsanctum/app-sdk/clock";
import { describe, expect, it } from "vitest";

import {
  checkLine,
  placeLocalOrCloud,
  sourceDetail,
  sourceLocalOrCloud,
  sourceName,
} from "../src/models/sentences";
import { mac, now, router } from "./settings-models-fixtures";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

describe("the words for AI models", () => {
  it("names a source by its model and where it runs", () => {
    expect(sourceName("en", mac)).toBe("Qwen3 8B on Office Mac");
    expect(sourceName("en", router)).toBe("OpenAI: GPT-5 Mini with OpenRouter");
    const sanctum = { ...mac, kind: "sanctum" as const, computer: undefined };
    expect(sourceName("en", sanctum)).toBe("Qwen3 8B on Sanctum");
    expect(sourceDetail("en", sanctum)).toBe("Ollama");
    expect(sourceDetail("en", mac)).toBe("Ollama at 192.168.1.40:11434");
    expect(sourceDetail("en", router)).toBe("Key ending in 4f2a");
    expect(sourceName("en", { ...mac, computer: undefined })).toBe(
      "Qwen3 8B on 192.168.1.40:11434",
    );
    // A computer named by neither its name nor its address.
    const unnamed = { ...mac, computer: undefined, address: undefined };
    expect(sourceName("en", unnamed)).toBe("Qwen3 8B on a computer");
    expect(sourceDetail("en", unnamed)).toBe("Ollama");
  });

  it("says whether a model is Local or Cloud", () => {
    expect(placeLocalOrCloud("sanctum")).toBe("local");
    expect(placeLocalOrCloud("computer")).toBe("local");
    expect(placeLocalOrCloud("provider")).toBe("cloud");
    expect(sourceLocalOrCloud(mac)).toBe("local");
    expect(sourceLocalOrCloud({ ...mac, kind: "sanctum" })).toBe("local");
    expect(sourceLocalOrCloud(router)).toBe("cloud");
    // Ollama in the home passing the model on to ollama.com.
    expect(sourceLocalOrCloud({ ...mac, remote: true })).toBe("cloud");
    expect(sourceLocalOrCloud({ ...mac, kind: "sanctum", remote: true })).toBe(
      "cloud",
    );
  });

  it.each(["computer", "sanctum"] as const)(
    "uses the saved cloud check for an inactive %s source unless current status overrides it",
    (kind) => {
      const source = {
        ...mac,
        kind,
        inUse: false,
        check: {
          at: now.toISOString(),
          outcome: "failed",
          problem: "remote",
        } as const,
      };
      expect(sourceLocalOrCloud(source)).toBe("cloud");
      expect(sourceLocalOrCloud({ ...source, remote: false })).toBe("local");
      expect(sourceLocalOrCloud({ ...source, remote: true })).toBe("cloud");
    },
  );

  it("says how the last check went", () => {
    // A check that went well leaves the row quiet.
    expect(checkLine("en", clock, mac)).toBeUndefined();
    expect(checkLine("en", clock, router)?.text).toBe(
      "Answered, but may not use your home's AI tools well or act on your devices",
    );
    expect(
      checkLine("en", clock, {
        ...mac,
        check: {
          at: now.toISOString(),
          outcome: "failed",
          problem: "unreachable",
        },
      }),
    ).toMatchObject({
      text: expect.stringContaining("Nothing answered at 192.168.1.40:11434"),
      tone: "problem",
    });
    expect(
      checkLine("en", clock, { ...mac, downSince: "2026-11-23T11:02:00Z" })
        ?.text,
    ).toContain("Check that Office Mac is awake and Ollama is running there.");
    expect(
      checkLine("en", clock, {
        ...router,
        downSince: "2026-11-23T11:02:00Z",
        check: { at: now.toISOString(), outcome: "failed", problem: "key" },
      })?.text,
    ).toContain("OpenRouter didn't take that key.");
    expect(checkLine("en", clock, { ...mac, checking: true })?.tone).toBe(
      "plain",
    );
  });

  it("shows the selected model's current cloud status", () => {
    expect(
      checkLine("en", clock, {
        ...mac,
        remote: true,
        downSince: "2026-11-23T11:02:00Z",
      }),
    ).toEqual({
      text: "That model now runs on ollama.com, not on that computer. Choose one that runs there.",
      tone: "problem",
    });
    const savedFailure = {
      ...mac,
      check: {
        at: now.toISOString(),
        outcome: "failed",
        problem: "remote",
      } as const,
    };
    expect(
      checkLine("en", clock, { ...savedFailure, remote: false }),
    ).toBeUndefined();
    expect(
      checkLine("en", clock, { ...savedFailure, inUse: false })?.text,
    ).toContain("now runs on ollama.com");
  });
});
