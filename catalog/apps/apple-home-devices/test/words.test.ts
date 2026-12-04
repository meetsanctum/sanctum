import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { createAppleHomeDevicesApp } from "../src/index.js";
import { appleHomeDevicesWords } from "../src/words.js";

// Apple Home Devices' words in German: every entry worded, and its manifest,
// what adding and repairing its devices ask and refuse included, said in
// German throughout.

const { en, de } = appleHomeDevicesWords;

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de)).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(createAppleHomeDevicesApp());
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.name).toBe("Apple-Home-Geräte");
  const questions = german.driver?.questions;
  expect(questions?.airplayCode?.help).toBe(
    "Der Fernseher zeigt einen vierstelligen Code.",
  );
  expect(questions?.companionCode?.help).toBe(
    "Auf dem Fernseher steht ein neuer Code.",
  );
  expect(questions?.companionCode?.lasts?.again).toBe("Neuen Code zeigen");
  expect(german.driver?.refusals?.unreachable).toMatch(
    /^Der Fernseher ist nicht erreichbar\./,
  );
  expect(german.driver?.refusals?.speakerAccess).toContain(
    "„Mehr“, dann auf „Einstellungen des Zuhauses“ und „Lautsprecher & TV“",
  );
});
