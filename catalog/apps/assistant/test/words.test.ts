import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { app } from "../src/index.js";
import { de as stepDe } from "../src/step-words.de.js";
import { en as stepEn } from "../src/step-words.en.js";
import { assistantWords } from "../src/words.js";

// The Assistant's words in German: every entry worded, and its manifest
// said in German throughout.

const { en, de } = assistantWords;

it("words every entry in German", () => {
  // The model's line joins Local or Cloud and where it runs, and Cloud is
  // German too.
  expect(untranslatedEntries(en, de, ["7 · 8", "Cloud"])).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(app);
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.name).toBe("Assistent");
  expect(german.permissions[0]?.reason).toBe(
    "Um dein Licht zu steuern, wenn du darum bittest.",
  );
});

it("words every step it lists in German, but colours both languages share", () => {
  expect(
    untranslatedEntries(stepEn, stepDe, [
      "orange",
      "cyan",
      "magenta",
      "7 °C",
      "7–8 °C",
    ]),
  ).toEqual([]);
});
