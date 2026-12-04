import {
  deviceRegistration,
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { createDriverCore } from "@meetsanctum/app-testkit";
import { expect, it } from "vitest";

import { createEsphomeApp } from "../src/index.js";
import { esphomeWords } from "../src/words.js";
import { migrationsFolder } from "./support.js";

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

it("refreshes an offline device's saved problem and repair help at startup", async () => {
  const core = createDriverCore(createEsphomeApp(), { migrationsFolder });
  const key = "aa:bb:cc:00:00:01";
  core.registered.set(
    key,
    deviceRegistration.parse({
      key,
      name: "Relay",
      type: "unknown",
      capabilities: [],
    }),
  );
  core.availability.set(key, "offline");
  core.problems.set(key, {
    id: "keyMismatch",
    words: "The key changed",
    repair: { help: "Enter the new key.", asks: [] },
  });

  try {
    await core.start();

    expect(core.availability.get(key)).toBe("offline");
    expect(core.problems.get(key)).toMatchObject({
      id: "keyMismatch",
      words: en.problems.keyMismatch.words,
      repair: { help: en.problems.keyMismatch.help },
    });
  } finally {
    await core.stop();
    core.close();
  }
});
