// The curves follow siriwave 2.4.0's classic style, under the MIT licence:
//
// Copyright (c) 2020 Flavio Maria De Stefano
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.

// The wave's drawing: siriwave's classic curves (see this folder's README),
// each line's shape worked out once a frame and stroked three times, the
// two fringes first and the ink over them. One canvas and one shape per
// line keep a frame near 1.7 ms on a Shelly wall display.

/** The five curves, faintest first; the last is the main line. */
export const CURVES: readonly Readonly<{
  attenuation: number;
  opacity: number;
  width: number;
}>[] = [
  { attenuation: -2, opacity: 0.1, width: 1 },
  { attenuation: -6, opacity: 0.2, width: 1 },
  { attenuation: 4, opacity: 0.4, width: 1 },
  { attenuation: 2, opacity: 0.6, width: 1 },
  { attenuation: 1, opacity: 1, width: 1.5 },
];

/** How far each fringe sits from the ink, in CSS pixels: up left, down right. */
const FRINGE = { x: 1.5, y: 1 };

/** Waves across the width, and how far each turns in a 60 Hz frame. */
const FREQUENCY = 6;
const SPEED = 0.15;
const FRAME_MS = 1000 / 60;
/** Each step across is half siriwave's, which looks the same at this size. */
const STEP = 0.04;
/** The swing the wave holds when it stands still, siriwave's resting height. */
export const STILL_AMPLITUDE: number = 0.6;

export type WaveState = "listening" | "speaking";

export interface WaveColours {
  ink: string;
  iris: string;
  sky: string;
}

/** How high the wave swings for a voice's level, 0 to 1: lower while listening. */
export function amplitudeFor(state: WaveState, level: number) {
  const l = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  return state === "speaking" ? 0.15 + l * 1.3 : 0.12 + l * 0.6;
}

/** Moves the swing towards its target, as fast at any frame rate. */
export function ease(amplitude: number, target: number, ms: number) {
  return amplitude + (target - amplitude) * (1 - 0.9 ** (ms / FRAME_MS));
}

/** Turns the wave on by `ms`, kept within one turn. */
export function turn(phase: number, ms: number) {
  return (phase + ((Math.PI / 2) * SPEED * ms) / FRAME_MS) % (2 * Math.PI);
}

/** Positions across, from -2 to 2, and how much each may swing: none at the ends. */
const across: number[] = [];
const envelope: number[] = [];
for (let n = 0; n <= Math.round(4 / STEP); n++) {
  const i = -2 + n * STEP;
  across.push(i);
  envelope.push((4 / (4 + i ** 4)) ** 4);
}

export interface WaveFrame {
  /** The canvas's size in device pixels, and device pixels to a CSS pixel. */
  width: number;
  height: number;
  ratio: number;
  amplitude: number;
  phase: number;
  colours: WaveColours;
  fringes: boolean;
}

/** Draws one frame of the wave on a cleared canvas. */
export function drawWave(ctx: CanvasRenderingContext2D, f: WaveFrame) {
  const { width, height, ratio } = f;
  const middle = height / 2;
  const swing = Math.max(0, middle - 6 * ratio);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const shapes = CURVES.map((curve) => {
    const shape = new Path2D();
    const k = (0.6 * swing * f.amplitude) / curve.attenuation;
    for (let n = 0; n < across.length; n++) {
      const i = across[n]!;
      const x = (width * (i + 2)) / 4;
      const y = middle + k * envelope[n]! * Math.sin(FREQUENCY * i - f.phase);
      if (n === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    return shape;
  });
  const passes: [string, number, number][] = f.fringes
    ? [
        [f.colours.iris, -FRINGE.x, -FRINGE.y],
        [f.colours.sky, FRINGE.x, FRINGE.y],
        [f.colours.ink, 0, 0],
      ]
    : [[f.colours.ink, 0, 0]];
  for (const [colour, dx, dy] of passes) {
    ctx.setTransform(1, 0, 0, 1, dx * ratio, dy * ratio);
    ctx.strokeStyle = colour;
    shapes.forEach((shape, n) => {
      ctx.globalAlpha = CURVES[n]!.opacity;
      ctx.lineWidth = CURVES[n]!.width * ratio;
      ctx.stroke(shape);
    });
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
