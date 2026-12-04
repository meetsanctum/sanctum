import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { createEsphomeApp } from "../src/index.js";
import { esphomeWords } from "../src/words.js";

// ESPHome's words in German: every entry worded, its name and the words
// both languages share kept, and its manifest, its devices' problems and
// questions included, said in German throughout.

const { en, de } = esphomeWords;

it("words every entry in German", () => {
  expect(
    untranslatedEntries(en, de, [
      "ESPHome",
      "ESPHome 7",
      "Firmware",
      "Orange",
      "Pink",
      "7, 8",
    ]),
  ).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(createEsphomeApp());
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.name).toBe("ESPHome");
  expect(german.actions.map((action) => action.title)).toEqual([
    "Gerät",
    "Smarter Lautsprecher",
    "Leuchtring ändern",
  ]);
  expect(german.driver?.problems?.keyMismatch?.words).toBe(
    "Sein Verschlüsselungsschlüssel passt nicht",
  );
});
