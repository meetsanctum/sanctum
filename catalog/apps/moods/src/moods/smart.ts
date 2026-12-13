import type { Light } from "../targets.js";
import type { MoodIcon } from "./icons.js";
import {
  captureLight,
  keyOf,
  lightKey,
  type MoodLight,
} from "./light-states.js";
import type { Mood } from "./store.js";

// Smart moods: a definition from Moods' catalog, assigned to a room with a
// brightness and the lights it leaves off. It works out each light's state
// from the room's lights as they are, so a light added to the room joins
// in. Moods' actions and its pages share it, so it imports nothing at run
// time; its groups' and moods' names, in each language, are in the words
// modules, by id (words.ts).

export type SmartColour = { hue: number; saturation: number };

export type SmartDefinition = {
  /** Permanent: an assignment names it. */
  id: string;
  icon: MoodIcon;
  /** The brightness it starts at, 1 to 100. */
  brightness: number;
  /** One to five colours, handed out to the lights in turn. */
  colours: readonly SmartColour[];
};

type SmartGroup = {
  id: string;
  moods: readonly SmartDefinition[];
};

function preset<Id extends string>(
  id: Id,
  icon: MoodIcon,
  brightness: number,
  ...palette: [hue: number, saturation: number][]
): SmartDefinition & { id: Id } {
  return {
    id,
    icon,
    brightness,
    colours: palette.map(([hue, saturation]) => ({ hue, saturation })),
  };
}

/** The catalog, in the order the pages show it. */
export const smartCatalog = [
  {
    id: "calm",
    moods: [
      preset(
        "late-night-library-warm-corners",
        "book-open",
        50,
        [32, 66],
        [44, 52],
        [18, 48],
      ),
      preset("quiet-harbor", "waves", 53, [204, 44], [178, 36], [38, 42]),
      preset("golden-hour", "sunset", 65, [28, 73], [40, 37], [13, 64]),
      preset("candlelight", "flame", 32, [35, 58], [19, 77], [27, 75]),
      preset("lavender", "flower", 48, [255, 54], [323, 33], [266, 41]),
      preset("sea-glass", "waves", 54, [191, 46], [158, 47], [35, 31]),
      preset("hearth", "flame", 45, [28, 67], [11, 76], [33, 51]),
      preset("rose-garden", "heart", 51, [352, 46], [24, 43], [331, 58]),
    ],
  },
  {
    id: "focus",
    moods: [
      preset("daylight", "sun", 100, [199, 7], [49, 6], [205, 20]),
      preset("clear-sky", "sun", 89, [197, 67], [199, 27], [196, 4]),
      preset("reading", "book-open", 80, [37, 44], [47, 14], [38, 18]),
      preset("studio", "briefcase", 98, [26, 8], [0, 0], [228, 16]),
      preset("cool-mint", "trees", 80, [162, 49], [148, 15], [197, 49]),
      preset("fresh-air", "trees", 86, [191, 37], [51, 19], [147, 25]),
      preset("linen", "armchair", 71, [26, 23], [40, 14], [35, 31]),
      preset("glacier", "waves", 90, [209, 43], [174, 40], [201, 11]),
    ],
  },
  {
    id: "energy",
    moods: [
      preset(
        "morningsunshinethatneverquiteends",
        "sunrise",
        76,
        [42, 90],
        [58, 86],
        [24, 78],
      ),
      preset("circuit-bloom", "zap", 74, [132, 92], [186, 88], [82, 90]),
      preset("citrus", "sun", 90, [42, 84], [64, 78], [109, 68]),
      preset("coral-reef", "waves", 88, [10, 63], [178, 79], [337, 80]),
      preset("spring", "flower", 83, [105, 52], [52, 25], [333, 35]),
      preset("solstice", "sun", 84, [45, 75], [22, 84], [17, 53]),
      preset("blue-hour", "cloud-moon", 68, [217, 85], [261, 76], [344, 60]),
      preset("lagoon", "waves", 78, [170, 98], [205, 81], [76, 71]),
    ],
  },
  {
    id: "color",
    moods: [
      preset(
        "aurora",
        "sparkles",
        70,
        [190, 82],
        [132, 88],
        [300, 74],
        [48, 88],
      ),
      preset("crimson-pulse", "flame", 65, [348, 88], [12, 84], [318, 72]),
      preset(
        "chromaluminescentdreamscape",
        "palette",
        65,
        [212, 90],
        [276, 82],
        [184, 76],
        [52, 88],
      ),
      preset("northern-sky", "sparkles", 74, [158, 92], [242, 69], [179, 71]),
      preset("orchid", "flower", 67, [303, 73], [258, 70], [358, 43]),
      preset("jellyfish", "waves", 69, [218, 80], [316, 63], [184, 99]),
      preset("papaya", "palette", 72, [38, 87], [4, 66], [54, 66]),
      preset("rainforest", "trees", 66, [138, 80], [178, 51], [74, 61]),
    ],
  },
  {
    id: "night",
    moods: [
      preset("midnight", "moon", 24, [222, 89], [214, 83], [243, 74]),
      preset("moonlight", "moon", 35, [224, 44], [206, 30], [244, 43]),
      preset("embers", "flame", 22, [20, 83], [8, 84], [31, 77]),
      preset("twilight", "sunset", 42, [244, 63], [273, 64], [15, 55]),
      preset("night-light", "bed", 14, [30, 73], [14, 70], [27, 61]),
      preset("deep-ocean", "waves", 30, [220, 88], [190, 100], [227, 82]),
      preset("velvet", "palette", 39, [276, 80], [339, 81], [243, 75]),
      preset("stargazing", "star", 32, [239, 60], [252, 67], [206, 65]),
    ],
  },
] as const satisfies readonly SmartGroup[];

type CatalogGroup = (typeof smartCatalog)[number];
export type CatalogMood = CatalogGroup["moods"][number];
export type SmartGroupId = CatalogGroup["id"];
export type SmartMoodId = CatalogMood["id"];

export const smartDefinitions: readonly CatalogMood[] =
  smartCatalog.flatMap<CatalogMood>((group) => group.moods);

/** A definition by its id. */
export const smartDefinition = (id: string) =>
  smartDefinitions.find((definition) => definition.id === id);

/** What a room's smart mood was set to: its brightness and the lights it leaves off. */
export type SmartSettings = {
  brightness: number;
  off: { device: string; capability: string }[];
};

// Keep the same name and id order for assigning colours to saved moods.
const byName = (a: Light, b: Light) =>
  a.device.name.localeCompare(b.device.name) ||
  a.capability.id.localeCompare(b.capability.id) ||
  a.device.id.localeCompare(b.device.id);

/**
 * What a smart mood sets each of a room's lights to: the lights it leaves
 * off, off; the rest on at its brightness, each taking the definition's
 * colours in turn, by name. A light that cannot show a colour takes only
 * the brightness, and one that cannot dim only turns on.
 */
export function smartLights(
  definition: SmartDefinition,
  settings: SmartSettings,
  room: readonly Light[],
): MoodLight[] {
  const off = new Set(
    settings.off.map((each) => lightKey(each.device, each.capability)),
  );
  const sorted = [...room].sort(byName);
  let index = 0;
  return sorted.map((light) => {
    const at = { device: light.device.id, capability: light.capability.id };
    if (off.has(keyOf(light))) return { ...at, state: { on: false } };
    const colour = definition.colours[index % definition.colours.length]!;
    index += 1;
    const { features } = light.capability;
    return {
      ...at,
      state: {
        on: true,
        ...(features.brightness ? { brightness: settings.brightness } : {}),
        ...(features.color
          ? { hue: colour.hue, saturation: colour.saturation }
          : {}),
      },
    };
  });
}

/** Keep individual settings, deriving only lights that joined after Save. */
export function lightsOf(mood: Mood, room: readonly Light[]): MoodLight[] {
  if (mood.smart) {
    const definition = smartDefinition(mood.smart.definition);
    return definition ? smartLights(definition, mood.smart, room) : [];
  }
  if (!mood.includeNewLights) return mood.lights;
  const saved = new Set(
    mood.lights.map((l) => lightKey(l.device, l.capability)),
  );
  const added = room.filter((light) => !saved.has(keyOf(light)));
  if (!added.length) return mood.lights;

  const palette = mood.preset ? smartDefinition(mood.preset) : undefined;
  const lit = mood.lights.flatMap(({ state }) => (state.on ? [state] : []));
  const strongest = lit.sort(
    (a, b) => (b.brightness ?? 0) - (a.brightness ?? 0),
  )[0];
  const brightness = strongest?.brightness ?? palette?.brightness ?? 100;
  const extra = added
    .sort(byName)
    .map(({ device, capability }, index): MoodLight => {
      const target = { device: device.id, capability: capability.id };
      if (!strongest) return { ...target, state: { on: false } };
      const colour =
        palette?.colours[(lit.length + index) % palette.colours.length];
      // Capture also limits colour temperature and drops unsupported controls.
      return {
        ...target,
        state: captureLight({
          ...capability,
          state: {
            ...(colour ?? strongest),
            on: true,
            brightness,
          },
        }),
      };
    });
  return [...mood.lights, ...extra];
}
