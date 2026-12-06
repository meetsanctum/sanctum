import type { Language } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { mediaText, mediaTileText, type Media } from "../src/media";
import { mediaWords } from "../src/media-words";

// Media players' words: German words every entry, and a player's tile and
// detail say what it is doing in German.

const player = (state: Media["state"]) =>
  ({
    id: "media",
    kind: "media",
    sync: "synced",
    state,
    features: { playback: [], power: false, volume: null, mute: false },
  }) as unknown as Media;

// German says a live stream is "Live" too.
const sameInBoth = ["Live"];

const says = (language: Language, state: Media["state"]) =>
  mediaText(language, player(state));
const tileSays = (language: Language, state: Media["state"]) =>
  mediaTileText(language, player(state));

describe("media players' words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(mediaWords.en, mediaWords.de, sameInBoth),
    ).toEqual([]);
  });

  it("say what a player is doing in German", () => {
    const playing = {
      on: true,
      activity: "playing",
      media: { title: "Slow Horses" },
    } as const;
    expect(says("de", playing)).toBe("Läuft");
    expect(tileSays("de", playing)).toEqual({
      text: "Slow Horses",
      scrollStatus: true,
      playbackDescription: "Läuft",
    });
    expect(tileSays("de", { ...playing, activity: "paused" })).toEqual({
      text: "Slow Horses",
      scrollStatus: true,
      playbackDescription: "Pausiert",
    });
    expect(
      tileSays("de", {
        on: true,
        activity: "loading",
        media: { title: "Slow Horses" },
      } as Media["state"]),
    ).toEqual({ text: "", playbackDescription: "Wird geladen · Slow Horses" });
    expect(
      says("de", {
        on: true,
        activity: "idle",
        app: { id: "a", name: "Netflix" },
      } as Media["state"]),
    ).toBe("Ein · Netflix");
    expect(says("de", null)).toBe("Keine Wiedergabe");
  });
});
