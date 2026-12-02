import {
  aiToolRefusalSchema,
  replyTextMaxLength,
  type AiToolRefusal,
  type AiToolRefusalCode,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { replies } from "../src/replies.js";

// One refusal of every code, so a new code needs its words here too.
const samples: {
  [Code in AiToolRefusalCode]: Extract<AiToolRefusal, { code: Code }>;
} = {
  not_allowed: { code: "not_allowed" },
  areas_off: { code: "areas_off", areas: ["devices.control:light"] },
  offer_off: { code: "offer_off", app: "sanctum.example", item: "run" },
  offer_needs: {
    code: "offer_needs",
    app: "sanctum.example",
    item: "run",
    areas: [],
    items: ["read"],
  },
  apps_off: { code: "apps_off" },
  device_not_for_agents: { code: "device_not_for_agents", device: "lock" },
  needs_person: { code: "needs_person" },
  needs_screen: { code: "needs_screen" },
  not_found: { code: "not_found", thing: "device" },
  invalid_input: { code: "invalid_input" },
  history_too_far: { code: "history_too_far", days: 10 },
  unknown_tool: { code: "unknown_tool" },
  conflict: { code: "conflict" },
  limited: { code: "limited", what: "announcements", seconds: 30 },
  turn_ended: { code: "turn_ended" },
  unavailable: { code: "unavailable" },
  timeout: { code: "timeout" },
  failed: { code: "failed" },
  too_large: { code: "too_large" },
  mood_not_restorable: { code: "mood_not_restorable" },
  change_gone: { code: "change_gone", asked: true },
  speaker_offline: { code: "speaker_offline", device: "kitchen" },
  speaker_muted: { code: "speaker_muted", device: "kitchen" },
  speaker_turned_down: { code: "speaker_turned_down", device: "kitchen" },
  speaker_busy: { code: "speaker_busy", device: "kitchen" },
  speech_unavailable: { code: "speech_unavailable" },
};

describe("a tool's refusal, as the Assistant says it", () => {
  it.each(Object.values(samples))("words $code in each language", (refusal) => {
    expect(aiToolRefusalSchema.parse(refusal)).toEqual(refusal);
    const english = replies.en.refused(refusal);
    const german = replies.de.refused(refusal);
    for (const text of [english, german]) {
      expect(text).toMatch(/[.?]$/);
      expect(text.length).toBeLessThanOrEqual(replyTextMaxLength);
    }
    // Only a failure with nothing more to say shares its words with another.
    if (
      !["invalid_input", "unknown_tool", "failed", "too_large"].includes(
        refusal.code,
      )
    ) {
      expect(english).not.toBe(replies.en.refused({ code: "failed" }));
      expect(german).not.toBe(replies.de.refused({ code: "failed" }));
    }
  });

  it("words what it names by its values", () => {
    expect(replies.en.refused(samples.limited)).toBe(
      "Too many announcements just now. Try again in 30 seconds.",
    );
    expect(replies.de.refused(samples.limited)).toBe(
      "Zu viele Durchsagen. Versuch es in 30 Sekunden noch einmal.",
    );
    expect(replies.en.refused({ code: "history_too_far", days: 1 })).toBe(
      "I can only look back 1 day.",
    );
    expect(replies.de.refused(samples.history_too_far)).toBe(
      "Ich kann nur 10 Tage zurückschauen.",
    );
    expect(replies.en.refused({ code: "change_gone", asked: false })).toBe(
      replies.en.cannotPutBack,
    );
    expect(replies.en.refused({ code: "not_found", thing: "speaker" })).toBe(
      "That speaker isn't there.",
    );
  });
});
