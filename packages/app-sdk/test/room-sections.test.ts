import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";

import { brokenPromises } from "../src/contract.js";
import {
  defineAction,
  defineApp,
  defineEntityType,
  defineRoomSection,
  localizedSchema,
  pickRoomSectionTile,
  moodSchema,
  roomSectionTile,
  tileColour,
  tileShapeProblems,
  toStaticManifest,
  type AppDefinition,
  type RoomSectionDefinition,
} from "../src/index.js";

// Room sections: an app's part of every room's row, drawn by the shell from
// its entities of one type in the tile shape, as tiles or as buttons.

const moodState = z.object({
  placeId: z.string(),
  icon: z.enum(["sun", "moon"]),
  name: z.string(),
  order: z.number().int().min(0),
  active: z.boolean(),
  input: z.object({ id: z.string() }),
  // A type may keep more than its tiles show.
  smart: z.boolean(),
});
const moodType = defineEntityType({
  id: "example.scene",
  title: "Mood",
  state: moodState,
});
const action = (id: string, tier: "read" | "write" | "destructive") =>
  defineAction({
    id,
    title: id,
    tier,
    input: z.object({ id: z.string() }),
    output: z.object({}),
    run: async () => ({}),
  });
const runScene = action("example.runScene", "write");
const deleteScene = action("example.deleteScene", "destructive");
const section = defineRoomSection({
  id: "example.room",
  title: "Scenes",
  entityType: "example.scene",
  kind: "tiles",
  order: 200,
  press: runScene,
});

function app(
  changes: Partial<RoomSectionDefinition> = {},
  more: Partial<AppDefinition> = {},
): AppDefinition {
  return {
    id: "sanctum.example",
    name: "Example",
    version: "0.1.0",
    core: "^2.0.0",
    icon: { glyph: "sofa", color: "ember" },
    pages: ["main", "room"],
    permissions: [{ id: "devices.control:light", reason: "For the test." }],
    actions: [runScene, deleteScene],
    events: [],
    provides: {
      entities: [moodType],
      roomSections: [{ ...section, ...changes }],
    },
    ...more,
  };
}

describe("a room section", () => {
  it("is declared in the static manifest, with the action a tap calls", () => {
    expect(toStaticManifest(defineApp(app())).provides.roomSections).toEqual([
      {
        id: "example.room",
        title: "Scenes",
        entityType: "example.scene",
        kind: "tiles",
        order: 200,
        press: { action: "example.runScene" },
        preview: null,
      },
    ]);
  });

  it("may leave out its order", () => {
    const plain = app({ order: undefined });
    expect(toStaticManifest(defineApp(plain)).provides.roomSections).toEqual([
      expect.objectContaining({ order: 500 }),
    ]);
    expect(
      toStaticManifest(defineApp({ ...plain, provides: {} })).provides
        .roomSections,
    ).toEqual([]);
  });

  it.each<[string, Partial<RoomSectionDefinition>, RegExp]>([
    ["an id that is not namespaced", { id: "moods" }, /namespaced id/],
    ["no title", { title: " " }, /needs a title/],
    [
      "a kind other than tiles or buttons",
      { kind: "rows" as "tiles" },
      /kind tiles or buttons/,
    ],
    ["an order before Sanctum's", { order: 50 }, /an order from 300 to 799/],
    ["an order after any app's", { order: 800 }, /an order from 300 to 799/],
    ["an order that is not whole", { order: 350.5 }, /an order from 300/],
    [
      "a type the app does not provide",
      { entityType: "sun" },
      /does not provide/,
    ],
    [
      "an action that is not the app's",
      { press: action("example.other", "write") },
      /not one of the app's/,
    ],
    [
      "an action more than write",
      { press: deleteScene },
      /must be read or write/,
    ],
  ])("refuses %s", (_name, changes, error) => {
    expect(() => defineApp(app(changes))).toThrow(error);
  });

  it("may show buttons, with their sample for the app's settings", () => {
    const buttons = app({
      kind: "buttons",
      order: 300,
      preview: [{ icon: "sun", name: "Natural Light", active: true }],
    });
    expect(toStaticManifest(defineApp(buttons)).provides.roomSections).toEqual([
      expect.objectContaining({
        kind: "buttons",
        order: 300,
        preview: [{ icon: "sun", name: "Natural Light", active: true }],
      }),
    ]);
  });

  it("is one per app at most", () => {
    const two = app();
    expect(() =>
      defineApp({
        ...two,
        provides: {
          ...two.provides,
          roomSections: [section, { ...section, id: "example.other" }],
        },
      }),
    ).toThrow(/one room section at most/);
  });

  it("refuses a type without the tile shape", () => {
    const loose = defineEntityType({
      ...moodType,
      state: moodState.extend({ icon: z.string() }),
    });
    expect(() =>
      defineApp(
        app(
          {},
          {
            provides: { entities: [loose], roomSections: [section] },
          },
        ),
      ),
    ).toThrow(/example.scene, but its icon does not fit a tile/);
  });
});

describe("the tile shape", () => {
  it("is what a section's type keeps, beside anything else", () => {
    expect(tileShapeProblems(moodState)).toEqual([]);
    expect(
      roomSectionTile.safeParse({
        placeId: "office",
        icon: "sun",
        name: "Reading",
        order: 0,
        active: false,
        input: { id: "m1" },
        smart: true,
      }).success,
    ).toBe(true);
  });

  it("lets a state glow in up to four colours, faintly or not", () => {
    expect(tileShapeProblems(moodSchema)).toEqual([]);
    const tile = {
      placeId: "office",
      icon: "sun",
      name: "Reading",
      order: 0,
      active: false,
      input: { id: "m1" },
    };
    expect(
      roomSectionTile.parse({
        ...tile,
        colours: [{ hue: 120, saturation: 80 }, { colorTemperature: 370 }],
        dim: true,
      }),
    ).toMatchObject({
      colours: [{ hue: 120, saturation: 80 }, { colorTemperature: 370 }],
      dim: true,
    });
    expect(
      roomSectionTile.safeParse({
        ...tile,
        colours: Array.from({ length: 5 }, () => ({ colorTemperature: 370 })),
      }).success,
    ).toBe(false);
    expect(
      roomSectionTile.safeParse({
        ...tile,
        colours: [{ hue: 120, saturation: 80, colorTemperature: 370 }],
      }).success,
    ).toBe(false);
  });

  it.each<[string, z.ZodType]>([
    ["more than four colours", z.array(tileColour).max(5)],
    ["any number of colours", z.array(tileColour)],
    ["colours of another kind", z.array(z.string()).max(4)],
    [
      "string hue and saturation",
      z
        .array(z.strictObject({ hue: z.string(), saturation: z.string() }))
        .max(4),
    ],
    [
      "unbounded hue",
      z
        .array(
          z.strictObject({
            hue: z.number(),
            saturation: z.number().min(0).max(100),
          }),
        )
        .max(4),
    ],
    [
      "hue below zero",
      z
        .array(
          z.strictObject({
            hue: z.number().min(-1).max(360),
            saturation: z.number().min(0).max(100),
          }),
        )
        .max(4),
    ],
    [
      "hue above 360",
      z
        .array(
          z.strictObject({
            hue: z.number().min(0).max(361),
            saturation: z.number().min(0).max(100),
          }),
        )
        .max(4),
    ],
    [
      "saturation below zero",
      z
        .array(
          z.strictObject({
            hue: z.number().min(0).max(360),
            saturation: z.number().min(-1).max(100),
          }),
        )
        .max(4),
    ],
    [
      "saturation above 100",
      z
        .array(
          z.strictObject({
            hue: z.number().min(0).max(360),
            saturation: z.number().min(0).max(101),
          }),
        )
        .max(4),
    ],
    [
      "unbounded colour temperature",
      z.array(z.strictObject({ colorTemperature: z.number().int() })).max(4),
    ],
    [
      "fractional colour temperature",
      z
        .array(
          z.strictObject({ colorTemperature: z.number().min(50).max(1000) }),
        )
        .max(4),
    ],
    [
      "colour temperature below 50",
      z
        .array(
          z.strictObject({
            colorTemperature: z.number().int().min(0).max(1000),
          }),
        )
        .max(4),
    ],
    [
      "colour temperature above 1000",
      z
        .array(
          z.strictObject({
            colorTemperature: z.number().int().min(50).max(1001),
          }),
        )
        .max(4),
    ],
    [
      "a colour with more fields",
      z
        .array(z.strictObject({ hue: z.number(), lightness: z.number() }))
        .max(4),
    ],
  ])("refuses colours that allow %s", (_, colours) => {
    expect(
      tileShapeProblems(moodState.extend({ colours: colours.optional() })),
    ).toEqual(["its colours does not fit a tile"]);
  });

  it("accepts a localized name with supported languages", () => {
    expect(
      tileShapeProblems(
        moodState.extend({ name: localizedSchema(z.string()) }),
      ),
    ).toEqual([]);
  });

  it.each<[string, z.ZodType]>([
    ["an optional English name", z.strictObject({ en: z.string().optional() })],
    ["a numeric English name", z.strictObject({ en: z.number() })],
    [
      "a numeric German name",
      z.strictObject({ en: z.string(), de: z.number() }),
    ],
    [
      "an unsupported language",
      z.strictObject({ en: z.string(), fr: z.string() }),
    ],
    ["extra fields", z.looseObject({ en: z.string() })],
  ])("refuses a localized name schema that allows %s", (_, translations) => {
    expect(
      tileShapeProblems(
        moodState.extend({ name: z.union([z.string(), translations]) }),
      ),
    ).toEqual(["its name does not fit a tile"]);
  });

  it("picks only the tile's name and preserves translation-shaped action input", () => {
    const input = { en: "desk", de: "schreibtisch" };
    const tile = pickRoomSectionTile(
      {
        placeId: "office",
        icon: "sun",
        name: { en: "Desk", de: "Schreibtisch" },
        order: 0,
        active: false,
        input,
      },
      "de",
    );

    expect(tile.name).toBe("Schreibtisch");
    expect(tile.input).toBe(input);
    expectTypeOf(tile.input).toEqualTypeOf<typeof input>();
  });

  it("names each field a state lacks or has of another kind", () => {
    expect(
      tileShapeProblems(
        z.object({
          placeId: z.string(),
          icon: z.enum(["sun", "lamp"]),
          name: z.string().optional(),
          order: z.number(),
          active: z.string(),
          input: z.string(),
        }),
      ),
    ).toEqual([
      "its icon does not fit a tile",
      "its state needs name",
      "its order does not fit a tile",
      "its active does not fit a tile",
      "its input does not fit a tile",
    ]);
    expect(tileShapeProblems(z.string())).toEqual([
      "its state is not an object",
    ]);
  });
});

describe("the contract", () => {
  it("promises its room section's id", () => {
    const earlier = toStaticManifest(defineApp(app()));
    const next = toStaticManifest(
      defineApp({ ...app(), provides: { entities: [moodType] } }),
    );
    expect(brokenPromises(earlier, next)).toEqual(["roomSection example.room"]);
    expect(
      brokenPromises(earlier, {
        ...next,
        version: "0.2.0",
      }),
    ).toEqual([]);
  });
});
