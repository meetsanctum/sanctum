import { describe, expect, it } from "vitest";

import { coloursOf, moodColours } from "../../src/moods/colours.js";
import type { Mood } from "../../src/moods/store.js";
import { light } from "./home.js";

// The colours a mood's tile glows in: those its lights take when it runs.

const colour = (hue: number, saturation: number, brightness = 80) => ({
  on: true as const,
  brightness,
  hue,
  saturation,
});
const white = (colorTemperature: number, brightness = 80) => ({
  on: true as const,
  brightness,
  colorTemperature,
});
const off = { on: false as const };

describe("a mood's colours", () => {
  it.each([true, false])(
    "keep a temperature-only light's white, on=%s",
    (on) => {
      const room = [
        light(
          "desk",
          { on, colorTemperature: 153 },
          {
            features: { colorTemperature: { min: 153, max: 500 } },
          },
        ),
      ];
      const mood: Mood = {
        id: "aurora",
        roomId: "office",
        name: "Aurora",
        icon: "sparkles",
        lights: [],
        smart: { definition: "aurora", brightness: 15, off: [] },
      };

      expect(coloursOf(mood, room)).toEqual({
        colours: [{ colorTemperature: 153 }],
        dim: true,
      });
    },
  );

  it.each(["color", "temperature"] as const)(
    "keeps a custom mood's omitted colour in %s mode",
    (colorMode) => {
      const room = [
        light(
          "desk",
          {
            on: false,
            colorMode,
            hue: 280,
            saturation: 80,
            colorTemperature: 153,
          },
          {
            features: { color: true, colorTemperature: { min: 153, max: 500 } },
          },
        ),
      ];
      const mood: Mood = {
        id: "reading",
        roomId: "office",
        name: "Reading",
        icon: "book-open",
        smart: null,
        lights: [
          {
            device: "desk",
            capability: "light",
            state: { on: true, brightness: 40 },
          },
        ],
      };

      expect(coloursOf(mood, room)).toEqual({
        colours: [
          colorMode === "color"
            ? { hue: 280, saturation: 80 }
            : { colorTemperature: 153 },
        ],
      });
      mood.lights[0]!.state = { on: true, colorTemperature: 370 };
      expect(coloursOf(mood, room)).toEqual({
        colours: [{ colorTemperature: 370 }],
      });
    },
  );

  it("are each colour its lights take, most lights' first", () => {
    expect(
      moodColours([
        colour(280, 80),
        colour(120, 90),
        colour(30, 100),
        colour(121, 88),
      ]),
    ).toEqual({
      colours: [
        { hue: 120, saturation: 90 },
        { hue: 280, saturation: 80 },
        { hue: 30, saturation: 100 },
      ],
    });
  });

  it("count colours that look alike as one, hues across red too", () => {
    expect(
      moodColours([colour(75, 85), colour(83, 92), colour(95, 89)]),
    ).toEqual({ colours: [{ hue: 75, saturation: 85 }] });
    expect(moodColours([colour(355, 80), colour(8, 80)])).toEqual({
      colours: [{ hue: 355, saturation: 80 }],
    });
    expect(
      moodColours([colour(120, 90), colour(120, 40)]).colours,
    ).toHaveLength(2);
  });

  it("show a white as its own colour, close whites as one", () => {
    expect(moodColours([white(370), white(400), white(182)])).toEqual({
      colours: [{ colorTemperature: 370 }, { colorTemperature: 182 }],
    });
  });

  it("show warm white for a light that only dims", () => {
    expect(moodColours([{ on: true, brightness: 60 }])).toEqual({
      colours: [{ colorTemperature: 370 }],
    });
  });

  it("are four at most", () => {
    expect(
      moodColours([0, 60, 120, 180, 240].map((hue) => colour(hue, 100)))
        .colours,
    ).toHaveLength(4);
  });

  it("leave out lights it turns off, and are none when it turns every light off", () => {
    expect(moodColours([off, colour(200, 50)])).toEqual({
      colours: [{ hue: 200, saturation: 50 }],
    });
    expect(moodColours([off, off])).toEqual({});
    expect(moodColours([])).toEqual({});
  });

  it("are faint when every light it turns on is at 20% or less", () => {
    expect(moodColours([white(454, 10), colour(30, 90, 20), off])).toEqual({
      colours: [{ colorTemperature: 454 }, { hue: 30, saturation: 90 }],
      dim: true,
    });
    expect(moodColours([white(454, 10), white(454, 21)]).dim).toBeUndefined();
  });
});
