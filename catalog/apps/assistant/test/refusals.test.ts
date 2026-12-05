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
  [Code in AiToolRefusalCode]: {
    refusal: Extract<AiToolRefusal, { code: Code }>;
    en: string;
    de: string;
  };
} = {
  not_allowed: {
    refusal: { code: "not_allowed" },
    en: "I'm not allowed to do that.",
    de: "Das darf ich nicht.",
  },
  areas_off: {
    refusal: { code: "areas_off", areas: ["devices.control:light"] },
    en: "I'm not allowed to do that. It can be switched on in Settings, What AI Agents Can Use.",
    de: "Das darf ich nicht. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
  },
  offer_off: {
    refusal: { code: "offer_off", app: "sanctum.example", item: "example.run" },
    en: "I'm not allowed to do that. It can be switched on in the app's settings.",
    de: "Das darf ich nicht. Das lässt sich in den Einstellungen der App einschalten.",
  },
  offer_needs: {
    refusal: {
      code: "offer_needs",
      app: "sanctum.example",
      item: "example.run",
      areas: [],
      items: ["example.read"],
    },
    en: "I'm not allowed to do that. It can be switched on in the app's settings.",
    de: "Das darf ich nicht. Das lässt sich in den Einstellungen der App einschalten.",
  },
  apps_off: {
    refusal: { code: "apps_off" },
    en: "I'm not allowed to use what apps bring. Each app's settings decide it.",
    de: "Ich darf nichts nutzen, was Apps mitbringen. Das entscheiden die Einstellungen jeder App.",
  },
  device_not_for_agents: {
    refusal: { code: "device_not_for_agents", device: "lock" },
    en: "Only a person can change that device.",
    de: "Dieses Gerät kann nur ein Mensch ändern.",
  },
  needs_person: {
    refusal: { code: "needs_person" },
    en: "A person needs to do that.",
    de: "Das muss ein Mensch machen.",
  },
  needs_screen: {
    refusal: { code: "needs_screen" },
    en: "Only someone at a screen can do that.",
    de: "Das geht nur an einem Bildschirm.",
  },
  not_found: {
    refusal: { code: "not_found", thing: "device" },
    en: "That device isn't there.",
    de: "Dieses Gerät gibt es nicht.",
  },
  invalid_input: {
    refusal: { code: "invalid_input" },
    en: "That didn't work.",
    de: "Das hat nicht geklappt.",
  },
  history_too_far: {
    refusal: { code: "history_too_far", days: 10 },
    en: "I can only look back 10 days.",
    de: "Ich kann nur 10 Tage zurückschauen.",
  },
  unknown_tool: {
    refusal: { code: "unknown_tool" },
    en: "That didn't work.",
    de: "Das hat nicht geklappt.",
  },
  conflict: {
    refusal: { code: "conflict" },
    en: "That clashes with how things are now.",
    de: "Das passt nicht dazu, wie es gerade ist.",
  },
  limited: {
    refusal: { code: "limited", what: "announcements", seconds: 30 },
    en: "There have been too many announcements just now. Try again in 30 seconds.",
    de: "Gerade gab es zu viele Durchsagen. Versuch es in 30 Sekunden noch einmal.",
  },
  turn_ended: {
    refusal: { code: "turn_ended" },
    en: "The request ended before that was done.",
    de: "Die Anfrage war vorbei, bevor das erledigt war.",
  },
  unavailable: {
    refusal: { code: "unavailable" },
    en: "The app isn't running just now. Try again in a while.",
    de: "Die App läuft gerade nicht. Versuch es später noch einmal.",
  },
  timeout: {
    refusal: { code: "timeout" },
    en: "The app didn't answer in time.",
    de: "Die App hat nicht rechtzeitig geantwortet.",
  },
  failed: {
    refusal: { code: "failed" },
    en: "That didn't work.",
    de: "Das hat nicht geklappt.",
  },
  too_large: {
    refusal: { code: "too_large" },
    en: "That didn't work.",
    de: "Das hat nicht geklappt.",
  },
  mood_not_restorable: {
    refusal: { code: "mood_not_restorable" },
    en: "I can't undo a mood.",
    de: "Eine Stimmung kann ich nicht rückgängig machen.",
  },
  change_gone: {
    refusal: { code: "change_gone", asked: true },
    en: "That change can't be put back anymore.",
    de: "Diese Änderung kann ich nicht mehr zurückstellen.",
  },
  speaker_offline: {
    refusal: { code: "speaker_offline", device: "kitchen" },
    en: "That speaker is offline.",
    de: "Dieser Lautsprecher ist offline.",
  },
  speaker_muted: {
    refusal: { code: "speaker_muted", device: "kitchen" },
    en: "That speaker is muted.",
    de: "Dieser Lautsprecher ist stummgeschaltet.",
  },
  speaker_turned_down: {
    refusal: { code: "speaker_turned_down", device: "kitchen" },
    en: "That speaker is turned all the way down.",
    de: "Dieser Lautsprecher ist ganz heruntergedreht.",
  },
  speaker_busy: {
    refusal: { code: "speaker_busy", device: "kitchen" },
    en: "That speaker already has announcements waiting. Try again in a minute.",
    de: "Bei diesem Lautsprecher warten schon Durchsagen. Versuch es in einer Minute noch einmal.",
  },
  speech_unavailable: {
    refusal: { code: "speech_unavailable" },
    en: "Speech isn't running just now.",
    de: "Die Sprachausgabe läuft gerade nicht.",
  },
};

describe("a tool's refusal, as the Assistant says it", () => {
  it.each(Object.values(samples))(
    "words $refusal.code in each language",
    ({ refusal, en, de }) => {
      expect(aiToolRefusalSchema.parse(refusal)).toEqual(refusal);
      for (const [language, expected] of [
        ["en", en],
        ["de", de],
      ] as const) {
        const text = replies[language].refused(refusal);
        expect(text).toBe(expected);
        expect(text).toMatch(/[.?]$/);
        expect(text.length).toBeLessThanOrEqual(replyTextMaxLength);
      }
    },
  );

  it("words what it names by its values", () => {
    expect(replies.en.refused({ code: "history_too_far", days: 1 })).toBe(
      "I can only look back 1 day.",
    );
    expect(replies.en.refused({ code: "change_gone", asked: false })).toBe(
      replies.en.cannotPutBack,
    );
    expect(replies.en.refused({ code: "not_found", thing: "speaker" })).toBe(
      "That speaker isn't there.",
    );
  });
});
