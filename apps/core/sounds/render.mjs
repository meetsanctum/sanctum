// Renders Cuelume's press theme success and error cues, as play() sounds them
// at its normal emphasis and full volume, as loud as Piper's words, into the
// 16-bit mono WAV files beside this script. Cuelume synthesizes its cues with
// Web Audio, so they are rendered once offline and kept as files: the core
// has no Web Audio, and a smart speaker only plays a file.
//
// Run it from a folder with its two packages installed, as README.md says:
//   npm install cuelume@0.2.10 node-web-audio-api@2.3.0
//   node <this folder>/render.mjs

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chimeRates, renderChimeWav } from "./wav.ts";

const here = dirname(fileURLToPath(import.meta.url));
// The packages come from the folder it runs in, not from beside this script.
const require = createRequire(join(process.cwd(), "render.mjs"));
const cuelume = dirname(require.resolve("cuelume/package.json"));
// Cuelume's renderer isn't among its exports, so it's loaded by its path.
const load = (path) => import(pathToFileURL(join(cuelume, "dist", path)).href);
const { OfflineAudioContext } = await import(
  pathToFileURL(require.resolve("node-web-audio-api")).href
);
const { createOutput } = await load("audio/output.js");
const { renderRecipe } = await load("audio/render.js");
const { shapeFor } = await load("sounds/context.js");
const { THEMES } = await load("sounds/themes.js");

// Noise layers start at a random point in Cuelume's noise: a fixed sequence
// renders the same files each time.
let seed = 1;
Math.random = () => {
  seed = (seed * 16_807) % 2_147_483_647;
  return (seed - 1) / 2_147_483_646;
};

for (const cue of ["success", "error"]) {
  const rate = chimeRates[cue];
  const context = new OfflineAudioContext({
    numberOfChannels: 1,
    length: rate * 3,
    sampleRate: rate,
  });
  const recipe = THEMES.press[cue];
  const played = {
    recipe,
    volume: 1,
    emphasis: "normal",
    shape: shapeFor(cue, {}, "normal", Infinity),
    step: 0,
  };
  let bus;
  renderRecipe(
    context,
    () => (bus ??= createOutput(context)),
    new Map(),
    cue,
    played,
    "both",
  );
  const sound = (await context.startRendering()).getChannelData(0);
  const { wav, seconds, peakDb } = renderChimeWav(cue, sound);
  writeFileSync(join(here, `${cue}.wav`), wav);
  console.log(
    `${cue}.wav: ${seconds.toFixed(2)} s at ${rate} Hz, peak ${peakDb.toFixed(1)} dBFS`,
  );
}
// Cuelume's own cleanup timers would keep it running a second longer.
process.exit(0);
