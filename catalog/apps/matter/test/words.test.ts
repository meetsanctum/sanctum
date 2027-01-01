import { toStaticManifest, untranslatedWords } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";
import { createMatterApp } from "../src/index.js";
import { de } from "../src/words.de.js";
import { en } from "../src/words.en.js";

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de, ["Matter"])).toEqual([]);
});

it("says its manifest in German too", () => {
  expect(untranslatedWords(toStaticManifest(createMatterApp()), "de")).toEqual(
    [],
  );
});
