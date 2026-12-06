import { describe, expect, it } from "vitest";

import { glowOf, lightColour } from "../src/tiles";

describe("lightColour", () => {
  it("shows warm white for a light that only dims", () => {
    expect(lightColour({ on: true, brightness: 80 })).toBe("#ffcfa3");
  });

  it("follows a colour temperature", () => {
    expect(
      lightColour({
        on: true,
        colorMode: "temperature",
        colorTemperature: 154,
      }),
    ).toBe("#fffefc");
  });

  it("follows a colour, lightened for Carbon text", () => {
    expect(
      lightColour({ on: true, colorMode: "color", hue: 240, saturation: 100 }),
    ).toBe("#7373ff");
  });
});

// The glow's layers, each "radial-gradient(… at <corner>, rgb(r g b / a%) …)".
const layersOf = (background: string) =>
  [
    ...background.matchAll(/at (\S+ \S+), rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/g),
  ].map(([, corner, r, g, b, alpha]) => ({
    corner,
    rgb: [Number(r), Number(g), Number(b)],
    alpha: Number(alpha) / 100,
  }));

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: number[], b: number[]) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
};
const over = (top: number[], alpha: number, under: number[]) =>
  top.map((channel, index) => channel * alpha + under[index]! * (1 - alpha));
// The dashboard's lightest point under the glow's Carbon glass at 36%.
const glass = over([0x22, 0x23, 0x26], 0.36, [0x6e, 0x5b, 0x43]);

// Every colour a mood's or natural light's lights are likely to take: each
// hue in steps, at full and half saturation, and whites from 2,000 K to
// 6,500 K.
const colours = [
  ...Array.from({ length: 24 }, (_, step) => [
    { hue: step * 15, saturation: 100 },
    { hue: step * 15, saturation: 40 },
  ]).flat(),
  ...[500, 370, 286, 250, 182, 154].map((colorTemperature) => ({
    colorTemperature,
  })),
];

describe("glowOf", () => {
  it("has nothing to glow in without colours", () => {
    expect(glowOf(undefined)).toBeNull();
    expect(glowOf([])).toBeNull();
  });

  it("glows each colour from a corner, most lights' first top left", () => {
    const glow = glowOf([
      { hue: 120, saturation: 100 },
      { hue: 280, saturation: 80 },
      { hue: 30, saturation: 100 },
      { colorTemperature: 370 },
    ])!;
    expect(layersOf(glow).map((layer) => layer.corner)).toEqual([
      "0% 0%",
      "100% 100%",
      "100% 0%",
      "0% 100%",
    ]);
    expect(layersOf(glow)[0]!.rgb).toEqual([0, 255, 0]);
  });

  it("glows a single colour from two corners", () => {
    const layers = layersOf(glowOf([{ hue: 120, saturation: 100 }])!);
    expect(layers.map((layer) => layer.corner)).toEqual(["0% 0%", "100% 100%"]);
    expect(layers[0]!.rgb).toEqual(layers[1]!.rgb);
  });

  it("keeps White names readable on every colour over the lightest dashboard", () => {
    for (const colour of colours) {
      const [layer] = layersOf(glowOf([colour])!);
      expect(layer!.alpha).toBeLessThanOrEqual(0.3);
      expect(
        contrast([255, 255, 255], over(layer!.rgb, layer!.alpha, glass)),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("is fainter for a dim mood", () => {
    const [bright] = layersOf(glowOf([{ hue: 0, saturation: 100 }])!);
    const [dim] = layersOf(glowOf([{ hue: 0, saturation: 100 }], true)!);
    expect(bright!.alpha).toBe(0.3);
    expect(dim!.alpha).toBe(0.18);
  });

  it("shows four colours at most", () => {
    const five = Array.from({ length: 5 }, (_, step) => ({
      hue: step * 60,
      saturation: 100,
    }));
    expect(layersOf(glowOf(five)!)).toHaveLength(4);
  });
});
