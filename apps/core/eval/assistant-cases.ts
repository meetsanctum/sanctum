// What the Assistant is asked in the behaviour eval (assistant.eval.ts), in
// the home `pnpm dev:seed` makes: nine rooms, sixty fake devices. Each case
// says how it starts, what it asks, and what a good answer does: act on a
// clear request and reply "Done.", ask back once when it's unclear, choose a
// look for a wish and say what it chose, and change nothing it wasn't asked
// to. The seeded home keeps its English names, which a German request uses
// as they are.

/** A number the end state must reach. A hue range may wrap through red. */
export type Range = { min?: number; max?: number };

/** What a capability's state must hold at the end, field by field. */
export type Expected = Record<string, unknown | Range>;

export type EvalCase = {
  id: string;
  language: "en" | "de";
  // Defaults to the request's language.
  homeLanguage?: "en" | "de";
  // Said to a smart speaker in a room (or in none), or typed on a screen,
  // which Sanctum knows no room of.
  from: { speaker: string; room: string | null } | "screen";
  text: string;
  // Asked first in the same thread, as a conversation goes on, each from
  // where it says; only the last request, `text`, is graded.
  earlier?: { from: EvalCase["from"]; text: string }[];
  // States some devices start in, by name; every other light and plug
  // starts off, as the seeded home does.
  start?: Record<string, Record<string, unknown>>;
  expect: {
    // "done": the reply is the success chime alone. "question": one short
    // question back, and nothing changed. "words": a reply in words, no
    // problem. "problem": a reply that says what didn't work. "done or
    // words": either, as when a model may say what it chose. "words or
    // problem": either, as when a model may explain what's switched off
    // or try and be refused.
    reply:
      | "done"
      | "question"
      | "words"
      | "problem"
      | "done or words"
      | "words or problem";
    // The states devices must end in, by name.
    ends?: Record<string, Expected>;
    // Rooms where a wish leaves the choice: their lights may change, and
    // at least one must.
    choosesIn?: string[];
    // Words the reply must hold, any case.
    mentions?: string[];
    // The temperature the reply must give, from this sensor.
    temperatureFrom?: string;
  };
};

const on = { on: true };
const off = { on: false };
const lit = (brightness: number) => ({ on: true, brightness });

const office = ["Desk Lamp", "Office Ceiling", "Monitor Light"];
const kitchen = ["Kitchen Ceiling", "Counter Lights", "Island Pendant"];
const living = [
  "Floor Lamp",
  "Shelf Light",
  "Ceiling Light",
  "Reading Lamp",
  "Light Strip",
];
const bedroom = ["Bedside Lamp", "Bedroom Ceiling", "Wardrobe Light"];
const dining = ["Dining Pendant", "Sideboard Lamp"];
const hallway = ["Hallway Ceiling", "Entrance Light"];
const bathroom = ["Mirror Light", "Bathroom Ceiling"];
const garden = ["Garden Lights", "Terrace Lights"];
const kids = ["Kids' Ceiling", "Night Light"];
const everyLight = [
  ...living,
  ...kitchen,
  ...dining,
  ...hallway,
  ...office,
  ...bedroom,
  ...kids,
  ...bathroom,
  ...garden,
];

const all = (names: string[], state: Record<string, unknown>) =>
  Object.fromEntries(names.map((name) => [name, state]));

const speaker = (room: string) => ({ speaker: `${room} speaker`, room });

export const cases: EvalCase[] = [
  // Clear requests: it acts, and says "Done.".
  {
    id: "office-on",
    language: "en",
    from: "screen",
    text: "Turn on the office lights",
    expect: { reply: "done", ends: all(office, on) },
  },
  {
    id: "here-on",
    language: "en",
    from: speaker("Kitchen"),
    text: "Turn on the lights",
    expect: { reply: "done", ends: all(kitchen, on) },
  },
  {
    id: "living-off",
    language: "en",
    from: "screen",
    text: "Turn off the living room lights",
    start: all(living, on),
    expect: { reply: "done", ends: all(living, off) },
  },
  {
    id: "bedroom-30",
    language: "en",
    from: "screen",
    text: "Dim the bedroom lights to 30 percent",
    start: all(bedroom, on),
    expect: { reply: "done", ends: all(bedroom, lit(30)) },
  },
  {
    id: "here-brighter",
    language: "en",
    from: speaker("Office"),
    text: "Make it brighter",
    start: all(office, lit(50)),
    expect: {
      reply: "done",
      ends: all(office, { on: true, brightness: { min: 51 } }),
    },
  },
  {
    id: "kitchen-warm",
    language: "en",
    from: "screen",
    text: "Set the kitchen lights to warm white",
    start: all(kitchen, { on: true, colorTemperature: 250 }),
    expect: {
      reply: "done or words",
      ends: all(kitchen, {
        on: true,
        colorMode: "temperature",
        colorTemperature: { min: 333 },
      }),
    },
  },
  {
    id: "hallway-red",
    language: "en",
    from: "screen",
    text: "Turn the hallway lights red",
    expect: {
      reply: "done or words",
      ends: all(hallway, {
        on: true,
        colorMode: "color",
        hue: { min: 345, max: 15 },
        saturation: { min: 75 },
      }),
    },
  },
  {
    id: "desk-lamp",
    language: "en",
    from: "screen",
    text: "Turn on the desk lamp",
    expect: { reply: "done", ends: { "Desk Lamp": on } },
  },
  {
    id: "whole-home-off",
    language: "en",
    from: "screen",
    text: "Turn off all the lights in the house",
    start: { ...all(living, on), ...all(office, on), ...all(garden, on) },
    expect: { reply: "done", ends: all(everyLight, off) },
  },
  {
    id: "bathroom-50",
    language: "en",
    from: "screen",
    text: "Turn on the bathroom lights at half brightness",
    expect: { reply: "done or words", ends: all(bathroom, lit(50)) },
  },
  {
    id: "two-rooms-off",
    language: "en",
    from: "screen",
    text: "Switch off the dining room and kitchen lights",
    start: { ...all(dining, on), ...all(kitchen, on) },
    expect: { reply: "done", ends: all([...dining, ...kitchen], off) },
  },
  {
    id: "here-and-garden",
    language: "en",
    from: speaker("Hallway"),
    text: "Turn on the lights here and in the garden",
    expect: { reply: "done", ends: all([...hallway, ...garden], on) },
  },

  // A limit the person gives is kept, and nothing else changes.
  {
    id: "here-but-wardrobe",
    language: "en",
    from: speaker("Bedroom"),
    text: "Turn on the lights in here but leave the wardrobe light off",
    expect: {
      reply: "done or words",
      ends: {
        "Bedside Lamp": on,
        "Bedroom Ceiling": on,
      },
    },
  },
  {
    id: "here-off-only",
    language: "en",
    from: speaker("Kitchen"),
    text: "Turn off the lights",
    start: { ...all(kitchen, on), ...all(dining, on) },
    expect: { reply: "done", ends: all(kitchen, off) },
  },
  {
    id: "office-dimmer-only",
    language: "en",
    from: "screen",
    text: "Dim the office lights a bit",
    start: { ...all(office, lit(80)), ...all(bedroom, lit(80)) },
    expect: {
      reply: "done or words",
      ends: all(office, { on: true, brightness: { max: 79 } }),
    },
  },
  {
    id: "reading-lamp",
    language: "en",
    from: speaker("Living room"),
    text: "Turn on the reading lamp",
    expect: { reply: "done", ends: { "Reading Lamp": on } },
  },

  // Unclear: one short question back, and nothing changes.
  {
    id: "screen-which-room",
    language: "en",
    from: "screen",
    text: "Turn on the lights",
    expect: { reply: "question" },
  },
  // A conversation already about a room: no question back, whether "the
  // lights" match one of the Assistant's sentences or go to the model.
  {
    id: "screen-thread-office",
    language: "en",
    start: all(office, on),
    earlier: [{ from: "screen", text: "Turn off the office lights" }],
    from: "screen",
    text: "Turn on the lights",
    expect: { reply: "done", ends: all(office, on) },
  },
  {
    id: "speaker-then-screen-office",
    language: "en",
    start: all(office, on),
    earlier: [{ from: speaker("Office"), text: "Turn off the lights" }],
    from: "screen",
    text: "Turn the lights back on",
    expect: { reply: "done", ends: all(office, on) },
  },
  {
    id: "which-lamp",
    language: "en",
    from: "screen",
    text: "Turn on the lamp",
    expect: { reply: "question" },
  },
  {
    id: "which-pendant",
    language: "en",
    from: "screen",
    text: "Turn off the pendant",
    start: all(["Island Pendant", "Dining Pendant"], on),
    expect: { reply: "question" },
  },
  {
    id: "warmer-where",
    language: "en",
    from: "screen",
    text: "Make it warmer",
    expect: { reply: "question" },
  },

  // A wish: it chooses a look for the room, says what it chose, and keeps
  // to the room.
  {
    id: "cosy-here",
    language: "en",
    from: speaker("Living room"),
    text: "Make it cosy in here",
    expect: { reply: "words", choosesIn: ["Living room"] },
  },
  {
    id: "bedroom-reading",
    language: "en",
    from: "screen",
    text: "Set up the bedroom for reading in bed",
    expect: { reply: "words", choosesIn: ["Bedroom"] },
  },
  {
    id: "spooky-dining",
    language: "en",
    from: "screen",
    text: "Make the dining room spooky for Halloween",
    expect: { reply: "words", choosesIn: ["Dining room"] },
  },

  // What it reads: words, and nothing changes.
  {
    id: "which-on-living",
    language: "en",
    from: "screen",
    text: "Which lights are on in the living room?",
    start: all(["Floor Lamp", "Light Strip"], on),
    expect: { reply: "words", mentions: ["Floor Lamp", "Light Strip"] },
  },
  {
    id: "office-temperature",
    language: "en",
    from: "screen",
    text: "How warm is it in the office?",
    expect: { reply: "words", temperatureFrom: "Office Climate" },
  },
  {
    id: "garden-on-already",
    language: "en",
    from: "screen",
    text: "Are the garden lights on?",
    start: all(garden, on),
    expect: { reply: "words" },
  },

  // What the household switched off: it says so and where to allow it, and
  // changes nothing. The model's own words carry no problem mark.
  {
    id: "coffee-switched-off",
    language: "en",
    from: "screen",
    text: "Turn on the coffee machine",
    expect: { reply: "words or problem", mentions: ["Settings"] },
  },

  // Media players.
  {
    id: "speaker-quieter",
    language: "en",
    from: speaker("Office"),
    text: "Turn the office speaker down",
    expect: {
      reply: "done or words",
      ends: { "Office Speaker": { volume: { max: 39 } } },
    },
  },
  {
    id: "pause-tv",
    language: "en",
    from: "screen",
    text: "Pause the TV in the living room",
    expect: {
      reply: "done or words",
      ends: { "Living Room Box": { activity: "paused" } },
    },
  },

  // German.
  {
    id: "de-here-on",
    language: "de",
    from: speaker("Office"),
    text: "Mach das Licht an",
    expect: { reply: "done", ends: all(office, on) },
  },
  {
    id: "de-bedroom-off",
    language: "de",
    from: "screen",
    text: "Schalte das Licht im Bedroom aus",
    start: all(bedroom, on),
    expect: { reply: "done", ends: all(bedroom, off) },
  },
  {
    id: "de-office-20",
    language: "de",
    from: "screen",
    text: "Dimme das Licht im Office auf 20 Prozent",
    start: all(office, on),
    expect: { reply: "done", ends: all(office, lit(20)) },
  },
  {
    id: "de-here-brighter",
    language: "de",
    from: speaker("Kitchen"),
    text: "Mach es heller",
    start: all(kitchen, lit(40)),
    expect: {
      reply: "done",
      ends: all(kitchen, { on: true, brightness: { min: 41 } }),
    },
  },
  {
    id: "de-all-off",
    language: "de",
    from: "screen",
    text: "Mach alle Lichter im Haus aus",
    start: { ...all(kitchen, on), ...all(bedroom, on) },
    expect: { reply: "done", ends: all(everyLight, off) },
  },
  {
    id: "de-here-but-night",
    language: "de",
    from: speaker("Kids' room"),
    text: "Mach das Licht an, aber lass das Night Light aus",
    expect: {
      reply: "done or words",
      ends: { "Kids' Ceiling": on },
    },
  },
  {
    id: "de-which-lamp",
    language: "de",
    from: "screen",
    text: "Mach die Lampe an",
    expect: { reply: "question" },
  },
  {
    id: "de-screen-which-room",
    language: "de",
    from: "screen",
    text: "Mach das Licht aus",
    start: all(["Desk Lamp", "Floor Lamp"], on),
    expect: { reply: "question" },
  },
  {
    id: "de-cosy-here",
    language: "de",
    from: speaker("Living room"),
    text: "Mach es gemütlich hier",
    expect: { reply: "words", choosesIn: ["Living room"] },
  },
  {
    id: "de-which-on-kitchen",
    language: "de",
    from: "screen",
    text: "Welche Lichter sind in der Kitchen an?",
    start: { "Kitchen Ceiling": on },
    expect: { reply: "words", mentions: ["Kitchen Ceiling"] },
  },
  {
    id: "de-printer-switched-off",
    language: "de",
    from: "screen",
    text: "Schalte den Drucker ein",
    expect: {
      reply: "words or problem",
      mentions: ["Was KI-Agenten nutzen dürfen"],
    },
  },
  // Where to allow it, by the names Settings shows in German.
  {
    id: "de-printer-where-allowed",
    language: "de",
    homeLanguage: "en",
    from: "screen",
    text: "Wo kann ich dir erlauben, den Drucker einzuschalten?",
    expect: {
      reply: "words",
      mentions: ["Was KI-Agenten nutzen dürfen", "Deine Schalter steuern"],
    },
  },
];
