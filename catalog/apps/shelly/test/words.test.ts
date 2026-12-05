import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { createShellyApp } from "../src/index.js";
import { shellyWords } from "../src/words.js";

// Shelly's words in German: every entry worded, its name kept, and its
// manifest, what adding and repairing its devices ask and refuse included,
// said in German throughout.

const { en, de } = shellyWords;

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de, ["Shelly"])).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(createShellyApp());
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.summary).toBe(
    "Bringt deine Shelly-Thermostate, -Schalter und -Sensoren in dein Zuhause.",
  );
  expect(german.driver?.questions?.password?.label).toBe("Passwort");
  expect(german.driver?.problems?.password?.words).toBe(
    "Sein Passwort fehlt oder funktioniert nicht mehr",
  );
});
