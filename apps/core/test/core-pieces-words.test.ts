import {
  pieceWordsProblems,
  pickPieceWords,
  schemaWordsProblems,
  translationsOf,
  untranslatedSchemaWords,
  type Localized,
  type PieceInfo,
} from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { corePieces, type CorePiece } from "../src/workflows/core-pieces.js";
import { pieceWords } from "../src/workflows/piece-words.js";
import { claimed, get, post, testCore } from "./support.js";

// The core's own workflow pieces speak each of Sanctum's languages, and the
// editor's list gives them in the client's, as it gives an app's.

const pieces = Object.entries(corePieces).flatMap(([kind, each]) =>
  Object.entries(each as Record<string, CorePiece>).map(([id, piece]) => ({
    at: `${kind}.${id}`,
    piece,
  })),
);

// A card's name that is only a field's value, such as {device}, needs no
// words of its own.
const onlyTokens = (words: Localized) =>
  typeof words === "string" && /^(\{\w+\}\s*)+$/.test(words);
const inGerman = (words: Localized) =>
  onlyTokens(words) ||
  translationsOf(words).some(([language]) => language === "de");

function untranslated({ title, words }: CorePiece) {
  const texts: Localized[] = [
    title,
    ...[
      words?.sentence,
      words?.card?.name,
      words?.card?.specifics,
      ...(words?.presets ?? []).flatMap((preset) => [
        preset.title,
        preset.sentence,
        preset.card?.name,
        preset.card?.specifics,
      ]),
    ].filter((text) => text !== undefined),
  ];
  return texts.filter((text) => !inGerman(text));
}

const schemaOf = (config: z.ZodType) =>
  z.toJSONSchema(config, { io: "input", unrepresentable: "any" });

describe("the core's own pieces", () => {
  it("have every title, sentence, card, preset and field in German", () => {
    for (const { at, piece } of pieces) {
      expect(untranslated(piece), at).toEqual([]);
      const schema = schemaOf(piece.config);
      for (const [name, field] of Object.entries(schema.properties ?? {})) {
        if (!field || typeof field !== "object" || field.hidden === true)
          continue;
        expect(field.title, `${at}.${name}`).toMatchObject({
          en: expect.any(String),
          de: expect.any(String),
        });
      }
      expect(untranslatedSchemaWords(schema, "de"), at).toEqual([]);
    }
    expect(untranslatedEntries(pieceWords.en, pieceWords.de, ["App"])).toEqual(
      [],
    );
  });

  it("keep the same fields in each language's words", () => {
    for (const { at, piece } of pieces) {
      expect(pieceWordsProblems(piece.words), at).toEqual([]);
      expect(schemaWordsProblems(schemaOf(piece.config)), at).toEqual([]);
    }
  });

  it.each(["en", "de"] as const)(
    "keep both times and the days in the %s time window",
    (language) => {
      const { sentence } = pickPieceWords(
        corePieces.condition.time.words,
        language,
      );
      expect(sentence).toContain("{after}");
      expect(sentence).toContain("{before}");
      expect(sentence).toContain("{days}");
    },
  );

  it("reach the editor in the client's language", async () => {
    const core = await testCore();
    const maya = await claimed(core);
    const list = async () =>
      (await get(core, "/api/workflows/pieces", maya)).json() as PieceInfo[];
    const own = (all: PieceInfo[], kind: string, id: string) =>
      all.find(
        (piece) => piece.app === null && piece.kind === kind && piece.id === id,
      )!;

    expect(own(await list(), "trigger", "time")).toMatchObject({
      title: "At a time of day",
      sentence: "At {time} {days}",
    });

    await post(core, "/api/places/home/update", { language: "de" }, maya);
    const german = await list();
    expect(own(german, "trigger", "time")).toMatchObject({
      title: "Zu einer Uhrzeit",
      sentence: "Um {time} {days}",
      // Groups stay the ids the client words.
      group: "Time",
    });
    expect(own(german, "trigger", "device")).toMatchObject({
      sentence: "{device} ändert sich",
      card: { name: "{device}", specifics: "Ändert sich" },
      config: {
        properties: {
          fromKnown: { title: "Nur bei einer Änderung" },
          forSeconds: { title: "Gehalten für Sekunden" },
        },
      },
    });
    expect(own(german, "trigger", "device").presets[0]).toMatchObject({
      title: "Schaltet sich ein",
      sentence: "{device} schaltet sich ein",
    });
    expect(own(german, "trigger", "sun").config).toMatchObject({
      properties: {
        event: { title: "Ereignis" },
        offsetMinutes: {
          title: "Zeitversatz in Minuten",
          offsetMinutes: true,
          default: 0,
        },
      },
    });
    expect(own(german, "step", "lights")).toMatchObject({
      sentence: "Das Licht in {place} {to}",
      config: {
        properties: {
          place: { title: "Ort", place: true },
          to: {
            title: "Aktion",
            labels: { on: "einschalten", dimmer: "dimmen" },
          },
        },
      },
    });
    expect(own(german, "condition", "lightLevel").config).toMatchObject({
      properties: { is: { labels: { darker: "dunkler als" } } },
    });
  });
});
