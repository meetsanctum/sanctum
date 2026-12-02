// The colours of a picture of what plays, for the veil behind it: a field,
// the picture's colours roughly where they sit in it, held dark and muted
// and softened into a small image the veil stretches over its glass. One
// averaged colour would cancel a photo's colours into grey (a blue jacket
// against green trees); the field keeps each where it is.
//
// The picture is averaged into 8 by 6 cells in linear light, so a bright
// corner doesn't wash a cell out. Each cell is held in OKLCH to lightness
// 0.25–0.45 and chroma 0.12 at most, so White text keeps 4.5:1 over every
// part of the field, not only over its average. The cells are drawn 4 times
// larger and softened with two passes of a box blur, still in linear light,
// which only mixes held colours and so never lifts the field above them.
// It is a few thousand sums once a picture, and the screen stretches the
// result: nothing is drawn at the screen's size.

// How light and how strong each part may be (OKLCH lightness and chroma).
const lightness = { min: 0.25, max: 0.45 };
const maxChroma = 0.12;

/** How many cells the picture is averaged into, across and down. */
export const fieldCells = { width: 8, height: 6 };
// How much larger the field is drawn than its cells, and how far its blur
// reaches, in the field's pixels.
const scale = 4;
const blurRadius = 2;
const blurPasses = 2;

/** The field's size in pixels: the cells drawn 4 times larger. */
export const fieldSize = {
  width: fieldCells.width * scale,
  height: fieldCells.height * scale,
};

// What shows where a picture is see-through: the veil's Carbon (#222326).
const carbon = [0x22, 0x23, 0x26].map((channel) => toLinear(channel));

function toLinear(channel: number) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function toChannel(linear: number) {
  const c = Math.min(1, Math.max(0, linear));
  const encoded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

// Linear sRGB to OKLab and back (Björn Ottosson's matrices).
function oklab(r: number, g: number, b: number) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function linearOf(L: number, a: number, b: number) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (channels: number[]) =>
  channels.every((channel) => channel >= 0 && channel <= 1);

// A colour in linear light held dark and muted, in linear light again.
function held(r: number, g: number, b: number) {
  const lab = oklab(r, g, b);
  const chroma = Math.hypot(lab.a, lab.b);
  let high = chroma > maxChroma ? maxChroma / chroma : 1;
  const L = Math.min(lightness.max, Math.max(lightness.min, lab.L));
  const colour = linearOf(L, lab.a * high, lab.b * high);
  if (inGamut(colour)) return colour;

  // Reduce chroma at a fixed lightness and hue. Clipping RGB would change
  // both and can make a colour brighter than the veil allows.
  let low = 0;
  let best = linearOf(L, 0, 0);
  for (let step = 0; step < 8; step += 1) {
    const keep = (low + high) / 2;
    const candidate = linearOf(L, lab.a * keep, lab.b * keep);
    if (inGamut(candidate)) {
      low = keep;
      best = candidate;
    } else {
      high = keep;
    }
  }
  return best;
}

// One pass of a box blur along a line of the field, the edges held.
function blurAlong(
  field: Float64Array,
  horizontal: boolean,
): Float64Array<ArrayBuffer> {
  const { width, height } = fieldSize;
  const out = new Float64Array(field.length);
  const reach = 2 * blurRadius + 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 3;
      for (let offset = -blurRadius; offset <= blurRadius; offset += 1) {
        const from = horizontal
          ? y * width + Math.min(width - 1, Math.max(0, x + offset))
          : Math.min(height - 1, Math.max(0, y + offset)) * width + x;
        for (let channel = 0; channel < 3; channel += 1) {
          out[at + channel]! += field[from * 3 + channel]! / reach;
        }
      }
    }
  }
  return out;
}

/**
 * The veil's field for a picture, from its pixels as a canvas gives them
 * (RGBA, 8 bits each, resized to `fieldSize`). Returns RGBA pixels of the
 * same size, or null for a fully transparent picture.
 */
export function artworkField(
  pixels: Uint8ClampedArray,
): Uint8ClampedArray<ArrayBuffer> | null {
  const { width, height } = fieldSize;
  const cells = fieldCells.width * fieldCells.height;
  const sums = new Float64Array(cells * 3);
  let opaque = false;
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor(y / scale);
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const alpha = (pixels[index + 3] ?? 0) / 255;
      if (alpha > 0) opaque = true;
      const cell = (row * fieldCells.width + Math.floor(x / scale)) * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        sums[cell + channel]! +=
          toLinear(pixels[index + channel] ?? 0) * alpha +
          carbon[channel]! * (1 - alpha);
      }
    }
  }
  if (!opaque) return null;

  const count = scale * scale;
  const colours = Array.from({ length: cells }, (_, cell) =>
    held(
      sums[cell * 3]! / count,
      sums[cell * 3 + 1]! / count,
      sums[cell * 3 + 2]! / count,
    ),
  );

  // The cells drawn larger, each pixel between the four cells nearest its
  // centre, as a canvas draws a small picture large.
  let field = new Float64Array(fieldSize.width * fieldSize.height * 3);
  const cellAt = (cx: number, cy: number) =>
    colours[
      Math.min(fieldCells.height - 1, Math.max(0, cy)) * fieldCells.width +
        Math.min(fieldCells.width - 1, Math.max(0, cx))
    ]!;
  for (let y = 0; y < fieldSize.height; y += 1) {
    const sy = (y + 0.5) / scale - 0.5;
    const top = Math.floor(sy);
    const down = sy - top;
    for (let x = 0; x < fieldSize.width; x += 1) {
      const sx = (x + 0.5) / scale - 0.5;
      const left = Math.floor(sx);
      const across = sx - left;
      const corners = [
        [cellAt(left, top), (1 - across) * (1 - down)],
        [cellAt(left + 1, top), across * (1 - down)],
        [cellAt(left, top + 1), (1 - across) * down],
        [cellAt(left + 1, top + 1), across * down],
      ] as const;
      const at = (y * fieldSize.width + x) * 3;
      for (const [colour, weight] of corners) {
        for (let channel = 0; channel < 3; channel += 1) {
          field[at + channel]! += colour[channel]! * weight;
        }
      }
    }
  }
  for (let pass = 0; pass < blurPasses; pass += 1) {
    field = blurAlong(blurAlong(field, true), false);
  }

  const out = new Uint8ClampedArray(fieldSize.width * fieldSize.height * 4);
  for (let pixel = 0; pixel < fieldSize.width * fieldSize.height; pixel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      out[pixel * 4 + channel] = toChannel(field[pixel * 3 + channel]!);
    }
    out[pixel * 4 + 3] = 255;
  }
  return out;
}
