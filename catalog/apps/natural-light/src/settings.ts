import { settingWords } from "@meetsanctum/app-sdk";
import { z } from "zod";

import { curveShapes, type CurveSettings } from "./curve.js";
import { inEachLanguage } from "./words.js";

// Natural Light's settings: whether it is on, and the curve, which Settings
// → Apps → Natural Light shows and the app's page opens. Switched off, no
// light changes with the day and each keeps the look it has; the lights
// left out stay as they were chosen.
// Colour temperature runs from 2,000 to 6,500 K in steps of 100, brightness
// from 20 to 100 % in steps of 5, and sunrise and sunset offsets up to two
// hours in steps of 15 minutes. A light shows a colour temperature within
// its own range. Their words are in the words modules (words.ts).

const kelvin = z.number().int().min(2000).max(6500).multipleOf(100);
const brightness = z.number().int().min(20).max(100).multipleOf(5);
const offset = z.number().int().min(-120).max(120).multipleOf(15);

/**
 * The curve's values alone, without their settings' words, as today's curve
 * carries them to the page (preview.ts).
 */
export const curveSchema = z.object({
  shape: z.enum(curveShapes),
  lowKelvin: kelvin,
  highKelvin: kelvin,
  lowBrightness: brightness,
  highBrightness: brightness,
  sunriseOffsetMinutes: offset,
  sunsetOffsetMinutes: offset,
}) satisfies z.ZodType<CurveSettings>;

export const naturalLightSettings = z.object({
  on: z
    .boolean()
    .default(true)
    .meta(
      settingWords({
        title: inEachLanguage((words) => words.settings.on),
        description: inEachLanguage((words) => words.settings.onAbout),
      }),
    ),
  shape: curveSchema.shape.shape.default("balanced").meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.shape),
      description: inEachLanguage((words) => words.settings.shapeAbout),
      options: {
        balanced: inEachLanguage((words) => words.settings.balanced),
        early_riser: inEachLanguage((words) => words.settings.earlyRiser),
      },
    }),
  ),
  lowKelvin: curveSchema.shape.lowKelvin.default(2000).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.lowKelvin),
      description: inEachLanguage((words) => words.settings.lowKelvinAbout),
    }),
  ),
  highKelvin: curveSchema.shape.highKelvin.default(5500).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.highKelvin),
      description: inEachLanguage((words) => words.settings.highKelvinAbout),
    }),
  ),
  lowBrightness: curveSchema.shape.lowBrightness.default(80).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.lowBrightness),
      description: inEachLanguage((words) => words.settings.lowBrightnessAbout),
    }),
  ),
  highBrightness: curveSchema.shape.highBrightness.default(100).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.highBrightness),
      description: inEachLanguage(
        (words) => words.settings.highBrightnessAbout,
      ),
    }),
  ),
  sunriseOffsetMinutes: curveSchema.shape.sunriseOffsetMinutes.default(0).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.sunriseOffset),
      description: inEachLanguage((words) => words.settings.sunriseOffsetAbout),
    }),
  ),
  sunsetOffsetMinutes: curveSchema.shape.sunsetOffsetMinutes.default(0).meta(
    settingWords({
      title: inEachLanguage((words) => words.settings.sunsetOffset),
      description: inEachLanguage((words) => words.settings.sunsetOffsetAbout),
    }),
  ),
}) satisfies z.ZodType<CurveSettings>;

/** The curve the household chose, from the app's settings (ctx.settings.get()). */
export function curveOf(settings: unknown): CurveSettings {
  const { on: _, ...curve } = naturalLightSettings.parse(settings);
  return curve;
}

/** The default curve, until the household changes it. */
export const defaultCurve: CurveSettings = curveOf({});

/** Whether natural light is on, from the app's settings. */
export const isOnIn = (settings: unknown): boolean =>
  naturalLightSettings.parse(settings).on;
