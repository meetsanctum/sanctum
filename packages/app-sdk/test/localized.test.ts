import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  defineAction,
  defineApp,
  defineEvent,
  defineTrigger,
  isLocalized,
  picked,
  pickManifest,
  sampleTile,
  settingWords,
  toStaticManifest,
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
  payload: z.object({ room: z.string() }),
});

const litUp = defineTrigger({
  id: "lamp.litUp",
  title: { en: "A lamp lights up", de: "Eine Lampe geht an" },
  event: lit,
  config: z.object({}),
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

  it.each(["^2.0.0", "^2.1.0 || ~2.0.5", "^2.1.0 || 2.0.0-beta.1"])(
    "refuses to serialize a translated reason with core range %s",
    (core) => {
      const app = defineApp(
        lamp({
          core,
          name: "Lamp",
          summary: undefined,
          settings: undefined,
          actions: [],
          provides: {},
          permissions: [
            { id: "places.read", reason: { en: "Knows your rooms." } },
          ],
        }),
      );
      expect(() => toStaticManifest(app)).toThrow(/2\.1\.0/);
      expect(
        toStaticManifest({
          ...app,
          permissions: [{ id: "places.read", reason: "Knows your rooms." }],
        }).core,
      ).toBe(core);
    },
  );

  it("keeps setting titles and descriptions as strings in Zod metadata and JSON Schema", () => {
    const title = { en: "Voice", de: "Stimme" };
    const description = { en: "How it speaks.", de: "Wie es spricht." };
    const voice = z
      .string()
      .default("en")
      .meta(settingWords({ title, description }));
    const settings = z.object({ voice });
    const english = { title: title.en, description: description.en };
    expect(voice.meta()).toMatchObject(english);
    expect(z.toJSONSchema(settings)).toMatchObject({
      properties: { voice: english },
    });
    expect(
      toStaticManifest(defineApp(lamp({ settings }))).settings?.properties
        .voice,
    ).toMatchObject({ title, description });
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
