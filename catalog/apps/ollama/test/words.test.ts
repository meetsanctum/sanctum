import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { createOllamaApp } from "../src/index.js";
import { ollamaWords } from "../src/words.js";

// Ollama's words in German: every entry worded, its brand's name kept, and
// its manifest said in German throughout.

const { en, de } = ollamaWords;

it("words every entry in German", () => {
  // The processor name and its already translated count use the same separator.
  expect(untranslatedEntries(en, de, ["Ollama", "7, 8"])).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(createOllamaApp());
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.name).toBe("Ollama");
  expect(german.actions.map((action) => action.title)).toContain(
    "Ein Modell herunterladen",
  );
});
