import {
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { createZigbeeApp } from "../src/index.js";
import { zigbeeWords } from "../src/words.js";

// Zigbee's words in German: every entry worded, its name kept, and its
// manifest said in German throughout.

const { en, de } = zigbeeWords;

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de, ["Zigbee"])).toEqual([]);
});

it("says its manifest in German too", () => {
  const manifest = toStaticManifest(createZigbeeApp());
  expect(untranslatedWords(manifest, "de")).toEqual([]);
  const german = pickManifest(manifest, "de");
  expect(german.name).toBe("Zigbee");
  expect(german.actions.map((action) => action.title)).toEqual([
    "Status der Bridge",
  ]);
});
