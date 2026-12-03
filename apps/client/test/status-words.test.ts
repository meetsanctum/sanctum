import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { statusWords } from "../src/status-words";
import {
  connectionText,
  fineText,
  formatBytes,
  problemTile,
  problemTitle,
  processorText,
  runningFor,
} from "../src/system-status";
import { piStatus } from "./system-status-fixtures";

// Settings → System's words: German words every entry, and the host's
// summaries read in the language they're given.

// Words German writes as English does: the page's name, services' and a
// connection's names, a day and a time or a model and its memory, and how
// warm the processor runs.
const sameInBoth = [
  "System",
  "Zigbee",
  "Ollama",
  "Piper",
  "Speech-to-Phrase",
  "Parakeet",
  "7, 8",
  "Ethernet",
  "Ethernet · 7",
  "warm",
  "normal",
];

describe("System's words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(statusWords.en, statusWords.de, sameInBoth),
    ).toEqual([]);
  });

  it("say the host in German", () => {
    const { host } = piStatus();
    expect(fineText("de", host!)).toBe(
      "Speicher, Arbeitsspeicher, Temperatur und Stromversorgung sind in Ordnung",
    );
    expect(fineText("de", { ...host!, memory: null, power: null })).toBe(
      "Speicher und Temperatur sind in Ordnung",
    );
    expect(formatBytes("de", 1_349_000_000)).toBe("1,35 GB");
    expect(formatBytes("de", 300)).toBe("unter 1 KB");
    expect(runningFor("de", 421_763)).toBe("4 Tage, 21 Stunden");
    expect(processorText("de", host!.processor)).toBe("4 Kerne mit 1,8 GHz");
    expect(connectionText("de", host!.network!)).toBe(
      "WLAN · Signal ausgezeichnet",
    );
  });

  it("say a problem in German, and on the Attention tile", () => {
    const storage = { kind: "storage", free: 800_000_000 } as const;
    expect(problemTitle("de", storage, "celsius")).toBe(
      "Speicher fast voll, 800 MB frei",
    );
    expect(problemTile("de", storage)).toEqual({
      title: "Speicher",
      value: "Fast voll",
    });
  });
});
