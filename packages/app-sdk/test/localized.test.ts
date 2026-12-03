import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  choice,
  defineAction,
  defineApp,
  defineEvent,
  defineTrigger,
  defineWidget,
  fieldTitle,
  isLocalized,
  picked,
  pickManifest,
  pickSchemaWords,
  pieceWordsProblems,
  sampleTile,
  schemaWordsProblems,
  settingWords,
  toStaticManifest,
  untranslatedWords,
  type AppDefinition,
} from "../src/index.js";

// Words an app gives in English and, where it has them, German: its
// definition and manifest keep each language, and a client gets one.

const glow = defineAction({
  id: "lamp.glow",
  title: { en: "Glow", de: "Leuchten" },
  tier: "write",
  input: z.object({ device: z.string() }),
  output: z.object({}),
  aboutDevice: { done: { en: "Glowed", de: "Hat geleuchtet" } },
  run: async () => ({}),
});

const lit = defineEvent({
  id: "lamp.lit",
  payload: z.object({ room: z.string(), colour: z.enum(["warm", "cool"]) }),
});

const litUp = defineTrigger({
  id: "lamp.litUp",
  title: { en: "A lamp lights up", de: "Eine Lampe geht an" },
  event: lit,
  config: z.object({
    colour: choice({
      warm: { en: "warm", de: "warm" },
      cool: { en: "cool", de: "kühl" },
    })
      .meta(fieldTitle({ en: "Colour", de: "Farbe" }))
      .optional(),
  }),
  words: {
    sentence: {
      en: "A lamp lights up {colour}",
      de: "Eine Lampe geht {colour} an",
    },
    card: { name: { en: "Lamp", de: "Lampe" }, specifics: "{colour}" },
    presets: [
      {
        title: { en: "A lamp lights up warm", de: "Eine Lampe geht warm an" },
        config: { colour: "warm" },
        sentence: { en: "Warm light comes on", de: "Warmes Licht geht an" },
        card: {
          name: { en: "Warm light", de: "Warmes Licht" },
          specifics: { en: "Lights up {colour}", de: "Leuchtet {colour}" },
        },
      },
    ],
    preview: { colour: { en: "cool", de: "kühl" } },
  },
});

function lamp(changes: Partial<AppDefinition> = {}): AppDefinition {
  return {
    id: "sanctum.example",
    name: { en: "Lamp", de: "Lampe" },
    version: "0.1.0",
    core: "^2.1.0",
    summary: { en: " Lights a lamp. ", de: " Macht eine Lampe an. " },
    permissions: [
      {
        id: "places.read",
        reason: { en: "Knows your rooms.", de: "Kennt deine Räume." },
        asked: {
          en: "when you choose a room",
          de: "sobald du einen Raum wählst",
        },
      },
    ],
    settings: z.object({
      // A choice between languages, whose options are keyed by language.
      voice: z
        .enum(["en", "de"])
        .default("en")
        .meta(
          settingWords({
            title: { en: "Voice", de: "Stimme" },
            description: { en: "How it speaks." },
            options: {
              en: { en: "English", de: "Englisch" },
              de: { en: "German", de: "Deutsch" },
            },
          }),
        ),
    }),
    actions: [glow],
    events: [lit],
    provides: { triggers: [litUp] },
    ...changes,
  };
}

describe("words in several languages", () => {
  it("are picked in a language, English where they have none in it", () => {
    expect(picked("Lamp", "de")).toBe("Lamp");
    expect(picked({ en: "Lamp", de: "Lampe" }, "de")).toBe("Lampe");
    expect(picked({ en: "Lamp" }, "de")).toBe("Lamp");
    expect(picked({ en: "Lamp", de: "Lampe" }, "en")).toBe("Lamp");
  });

  it("need English, and only languages Sanctum knows, each in words", () => {
    expect(isLocalized("Lamp")).toBe(true);
    expect(isLocalized({ en: "Lamp", de: "Lampe" })).toBe(true);
    expect(isLocalized({ en: "Lamp", de: undefined })).toBe(true);
    expect(isLocalized({ en: "Lamp", xx: undefined })).toBe(false);
    expect(isLocalized({ en: undefined, de: "Lampe" })).toBe(false);
    expect(isLocalized({ de: "Lampe" })).toBe(false);
    expect(isLocalized({ en: "Lamp", xx: "Lamp" })).toBe(false);
    expect(isLocalized({ en: "Lamp", de: 3 })).toBe(false);
    expect(isLocalized({ en: "Lamp", de: " " })).toBe(false);
    expect(isLocalized(["Lamp"])).toBe(false);
  });

  it("are what an app may give for its name, summary, reasons and titles", () => {
    expect(() => defineApp(lamp())).not.toThrow();
  });

  it("are checked in each language", () => {
    expect(() =>
      defineApp(
        lamp({ summary: { en: "Lights a lamp.", de: "Zwei\nZeilen" } }),
      ),
    ).toThrow();
    expect(() =>
      defineApp(lamp({ name: { en: "Lamp", fr: "Lampe" } as never })),
    ).toThrow();
    expect(() =>
      defineApp(
        lamp({
          permissions: [
            {
              id: "places.read",
              reason: "Knows your rooms.",
              asked: { en: "as you choose a room", de: "wenn du wählst" },
            },
          ],
        }),
      ),
    ).toThrow(/say when/);
  });

  it("stay in the manifest in each language, trimmed", () => {
    const manifest = toStaticManifest(defineApp(lamp()));
    expect(manifest.name).toEqual({ en: "Lamp", de: "Lampe" });
    expect(manifest.summary).toEqual({
      en: "Lights a lamp.",
      de: "Macht eine Lampe an.",
    });
    expect(manifest.permissions[0]?.reason).toEqual({
      en: "Knows your rooms.",
      de: "Kennt deine Räume.",
    });
    expect(manifest.actions[0]?.aboutDevice?.done).toEqual({
      en: "Glowed",
      de: "Hat geleuchtet",
    });
  });

  it("projects labels only for declared setting choices", () => {
    const settings = z.object({
      mode: z
        .enum(["auto", "manual"])
        .default("auto")
        .meta({
          title: "Mode",
          options: { auto: "Automatic", manual: "Manual", obsolete: null },
        }),
    });
    const manifest = toStaticManifest(defineApp(lamp({ settings })));
    expect(
      pickManifest(manifest, "en").settings?.properties.mode?.options,
    ).toEqual({ auto: "Automatic", manual: "Manual" });
  });

  it("reach a client in its language, the manifest's keys kept", () => {
    const manifest = toStaticManifest(defineApp(lamp()));
    const german = pickManifest(manifest, "de");
    expect(german.name).toBe("Lampe");
    expect(german.summary).toBe("Macht eine Lampe an.");
    expect(german.permissions[0]).toMatchObject({
      reason: "Kennt deine Räume.",
      asked: "sobald du einen Raum wählst",
    });
    expect(german.actions[0]).toMatchObject({
      title: "Leuchten",
      aboutDevice: { done: "Hat geleuchtet" },
    });
    expect(german.provides.triggers[0]?.title).toBe("Eine Lampe geht an");
    expect(german.settings?.properties.voice).toMatchObject({
      title: "Stimme",
      // English where German has none.
      description: "How it speaks.",
      options: { en: "Englisch", de: "Deutsch" },
    });
    expect(
      pickManifest(manifest, "en").settings?.properties.voice,
    ).toMatchObject({
      title: "Voice",
      options: { en: "English", de: "German" },
    });
  });

  it("reach a client's workflow editor in its language", () => {
    const manifest = toStaticManifest(defineApp(lamp()));
    expect(manifest.provides.triggers[0]?.config).toMatchObject({
      properties: {
        colour: {
          title: { en: "Colour", de: "Farbe" },
          labels: { cool: { en: "cool", de: "kühl" } },
        },
      },
    });
    const german = pickManifest(manifest, "de").provides.triggers[0];
    expect(german?.config).toMatchObject({
      properties: {
        colour: { title: "Farbe", labels: { warm: "warm", cool: "kühl" } },
      },
    });
    expect(german?.words).toMatchObject({
      sentence: "Eine Lampe geht {colour} an",
      card: { name: "Lampe", specifics: "{colour}" },
      presets: [
        {
          title: "Eine Lampe geht warm an",
          config: { colour: "warm" },
          sentence: "Warmes Licht geht an",
          card: { name: "Warmes Licht", specifics: "Leuchtet {colour}" },
        },
      ],
      preview: { colour: "kühl" },
    });
    expect(
      pickManifest(manifest, "en").provides.triggers[0]?.words?.sentence,
    ).toBe("A lamp lights up {colour}");
  });

  it("pick a schema's titles and labels, never a property called title", () => {
    const schema = {
      type: "object",
      title: { en: "Note", de: "Notiz" },
      properties: {
        title: { type: "string", title: { en: "Title", de: "Titel" } },
        tone: {
          anyOf: [{ type: "string", title: { en: "Tone", de: "Ton" } }],
        },
      },
      $defs: {
        en: { type: "string", ...fieldTitle({ en: "Text", de: "Zeichen" }) },
      },
      contentSchema: { title: { en: "Content", de: "Inhalt" } },
      labels: { a: { en: "First", de: "Erste" } },
      default: { title: { en: "kept" } },
    };
    const german = pickSchemaWords(schema, "de");
    expect(german).toEqual({
      ...schema,
      title: "Notiz",
      properties: {
        title: { type: "string", title: "Titel" },
        tone: { anyOf: [{ type: "string", title: "Ton" }] },
      },
      $defs: { en: { type: "string", title: "Zeichen" } },
      contentSchema: { title: "Inhalt" },
      labels: { a: "Erste" },
    });
    expect(schemaWordsProblems(schema)).toEqual([]);
    expect(
      schemaWordsProblems({
        properties: { tone: { title: { de: "Ton" }, labels: { a: 1 } } },
        contentSchema: { title: { de: "Inhalt" } },
      }),
    ).toEqual([
      "/contentSchema: its title needs words in English",
      "/properties/tone: its title needs words in English",
      "/properties/tone: each choice's label needs English",
    ]);
  });

  it("use the same tokens in each language of a piece's words", () => {
    expect(
      pieceWordsProblems({
        sentence: { en: "Glow in {room}", de: "Leuchten in {raum}" },
      }),
    ).toEqual([
      "its words in de must use the same {field} tokens as in English",
    ]);
    expect(
      pieceWordsProblems({ sentence: { de: "Leuchten" } as never }),
    ).toEqual(["its words need English, in languages Sanctum knows"]);
    expect(() =>
      defineApp(
        lamp({
          provides: {
            triggers: [
              defineTrigger({
                ...litUp,
                config: z.object({
                  colour: z
                    .string()
                    .meta({ title: { de: "Farbe" } } as never)
                    .optional(),
                }),
              }),
            ],
          },
        }),
      ),
    ).toThrow(/title needs words in English/);
  });

  it("names the workflow step when its input cannot be written as JSON Schema", () => {
    const step = defineAction({
      ...glow,
      input: z.object({ at: z.date() }),
      run: async () => ({}),
    });

    expect(() =>
      defineApp(lamp({ actions: [step], provides: { steps: [step] } })),
    ).toThrow(/"lamp\.glow".*JSON Schema.*Date/);
  });

  it("name a room section's sample tiles", () => {
    expect(
      sampleTile.parse({
        icon: "moon",
        name: { en: " Evening ", de: "Abend" },
        active: false,
      }).name,
    ).toEqual({ en: "Evening", de: "Abend" });
  });
});

describe("an app's untranslated words", () => {
  it("are named by where they are, a plain string being English only", () => {
    const card = defineWidget({
      id: "lamp.card",
      title: "Lamp",
      size: { columns: 4, rows: 2 },
      preview: {
        blocks: [
          { kind: "note", text: { en: "Warm white", de: "Warmweiß" } },
          {
            kind: "action",
            label: "Glow",
            action: "lamp.glow",
            input: { device: "desk" },
          },
        ],
      },
    });
    const manifest = toStaticManifest(
      defineApp(
        lamp({
          actions: [
            glow,
            defineAction({
              ...glow,
              id: "lamp.dim",
              title: "Dim",
              input: z.object({
                level: z.number().meta(fieldTitle("Level")),
                colour: choice({
                  warm: "warm",
                  cool: { en: "cool", de: "kühl" },
                }).meta(fieldTitle({ en: "Colour", de: "Farbe" })),
              }),
              run: async () => ({}),
            }),
          ],
          provides: { triggers: [litUp], widgets: [card] },
        }),
      ),
    );

    expect(untranslatedWords(manifest, "de")).toEqual([
      "settings.voice.description",
      "actions[lamp.dim].title",
      "actions[lamp.dim].input/properties/level/title",
      "actions[lamp.dim].input/properties/colour/labels/warm",
      "provides.widgets[lamp.card].title",
      "provides.widgets[lamp.card].preview.blocks[1].label",
      "provides.triggers[lamp.litUp].words.card.specifics",
    ]);
    expect(untranslatedWords(manifest, "en")).toEqual([]);
  });
});
