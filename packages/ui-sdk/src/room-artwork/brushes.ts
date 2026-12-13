type Paint = string | CanvasGradient;
type Stop = string | [number, string];
const black = [13, 12, 23],
  white = [255, 252, 240];
const blend = (a: number[], b: number[], p: number) =>
  a.map((n, i) => Math.min(255, Math.max(0, Math.round(n + (b[i]! - n) * p))));
const color = (v: number[], a = 1) => "rgba(" + v.join(",") + "," + a + ")";

// The pendant, wall wash and window each pick up a colour from the lights.
export function brushes(
  g: CanvasRenderingContext2D,
  hues: number[][],
  power: number[],
) {
  const W = 360,
    H = 176;
  const a = power[0]!,
    c = power[2]!;

  const light = (i: number, f = 1) => blend(black, hues[i]!, power[i]! * f);
  const air = blend(blend(light(1), light(2), 0.34), light(0), 0.18);
  const glowTone = (i: number, f = 1) =>
    blend(light(i, 1.85), white, power[i]! * f);
  const tone = (f: number, t = air) => color(blend(black, t, f));
  const shade = (i: number, f: number) => tone(f, light(i, 1.25));
  const shine = (i: number, f: number) => color(glowTone(i, f));
  const shadow = (f: number) => color(black, f);
  const linen = (f: number) => color(white, f);
  const base = blend([22, 21, 31], air, 0.26);
  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    paint: Paint,
    r = 0,
  ) => {
    g.fillStyle = paint;
    if (!r || typeof g.roundRect !== "function") return g.fillRect(x, y, w, h);
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  const path = (
    data: string,
    fill: Paint | null,
    stroke?: Paint | null,
    w = 1,
  ) => {
    const p = new Path2D(data);
    if (fill) {
      g.fillStyle = fill;
      g.fill(p);
    }
    if (stroke) {
      g.lineWidth = w;
      g.strokeStyle = stroke;
      g.stroke(p);
    }
  };
  const ellipse = (
    x: number,
    y: number,
    w: number,
    h: number,
    paint: Paint,
    rot = 0,
  ) => {
    g.beginPath();
    g.ellipse(x, y, w, h, rot, 0, Math.PI * 2);
    g.fillStyle = paint;
    g.fill();
  };
  const stops = (gr: CanvasGradient, arr: Stop[]) => {
    arr.forEach((e, i) =>
      Array.isArray(e)
        ? gr.addColorStop(...e)
        : gr.addColorStop(i / (arr.length - 1), e),
    );
    return gr;
  };
  const down = (y: number, h: number, ...arr: Stop[]) =>
    stops(g.createLinearGradient(0, y, 0, y + h), arr);
  const across = (x: number, w: number, ...arr: Stop[]) =>
    stops(g.createLinearGradient(x, 0, x + w, 0), arr);
  const spot = (
    x: number,
    y: number,
    w: number,
    h: number,
    col: number[],
    p = 1,
  ) => {
    if (!p) return;
    g.save();
    g.translate(x, y);
    g.scale(w, h);
    const grad = stops(g.createRadialGradient(0, 0, 0, 0, 0, 1), [
      color(col, p),
      [0.25, color(col, p * 0.78)],
      [0.64, color(col, p * 0.26)],
      color(col, 0),
    ]);
    rect(-1, -1, 2, 2, grad);
    g.restore();
  };
  const move = (x: number, y: number, s: number, fn: () => void, rot = 0) => {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.rotate(rot);
    fn();
    g.restore();
  };
  const glow = (
    i: number,
    x: number,
    y: number,
    w: number,
    h: number,
    intensity: number,
    cream = 0.25,
  ) => {
    g.save();
    g.globalCompositeOperation = "screen";
    spot(x, y, w, h, blend(hues[i]!, white, cream), intensity * power[i]!);
    g.restore();
  };
  const plant = (x: number, y: number, s: number, dir = 1) =>
    move(x, y, s, () => {
      g.scale(dir, 1);
      for (const [ex, ey, angle] of [
        [-13, -26, 0.45],
        [12, -39, -0.2],
        [-6, -46, 0.3],
        [18, -22, -0.8],
        [-21, -37, 0.95],
        [2, -28, 0.1],
        [28, -35, -0.8],
        [-23, -17, 1.4],
      ] as const) {
        g.beginPath();
        g.moveTo(0, -9);
        g.quadraticCurveTo(ex * 0.35, ey, ex, ey);
        g.strokeStyle = tone(0.12);
        g.lineWidth = 0.9;
        g.stroke();
        ellipse(
          ex,
          ey,
          4.2,
          11,
          across(ex - 5, 10, tone(0.24), tone(0.055), tone(0.15)),
          angle,
        );
        ellipse(ex, ey + 0.2, 0.52, 9, tone(0.19), angle);
      }
      path(
        "M-12 -16 L-10 -2 Q-10 0 -8 0 H8 Q10 0 10 -2 L12 -16Z",
        across(-12, 24, tone(0.5), tone(0.24), tone(0.08)),
      );
      ellipse(0, -16, 12, 1.4, tone(0.13));
    });
  const print = (x: number, y: number, w: number, h: number) =>
    move(x, y, 1, () => {
      rect(1, 2, w + 2, h + 2, shadow(0.16), 1);
      rect(0, 0, w, h, tone(0.1), 1);
      rect(0.3, 0.3, 0.8, h - 0.6, tone(0.59));
      rect(2, 2, w - 4, h - 4, tone(0.98));
      g.scale(w / 60, h / 74);
      rect(7, 7, 46, 60, tone(0.8));
      ellipse(39, 24, 10, 10, shade(0, 1));
      path("M7 33 Q23 22 32 39 T53 45 V67 H7 Z", tone(0.41));
      path("M7 47 Q20 56 31 49 T53 35 V67 H7Z", tone(0.18));
      path("M7 57 Q21 51 32 57 T53 58 V67 H7Z", tone(0.28));
    });
  const pillow = (
    x: number,
    y: number,
    s: number,
    rot: number,
    lightness: number,
    bed = false,
  ) =>
    move(
      x,
      y,
      s,
      () => {
        if (bed) g.scale(1.65, 0.91);
        rect(-2, 3, 32, 28, shadow(0.34), 7);
        path(
          "M0 0 Q15 2 30 0 Q28 6 30 14 T30 29 Q16 27 1 29 Q2 23 0 16 T0 0Z",
          across(
            -1,
            32,
            tone(lightness * 1.25),
            tone(lightness),
            tone(lightness * 0.78),
            tone(lightness * 0.45),
          ),
          tone(0.18),
          0.6,
        );
        path("M1 1 Q13 3 29 .8 Q12 7 1 1", linen(0.1));
        path(
          "M1 28 Q9 21 2 13 Q1 18 1 28 M28 2 L22 9 L28 5 M27 27 L19 22 L23 27Z",
          shadow(0.17),
        );
      },
      rot,
    );
  const dome = (x: number, y: number, r: number, lit: boolean) =>
    move(x, y, r / 19, () => {
      path(
        "M-19 0 Q-18 -18 0 -18 Q18 -18 19 0Z",
        lit
          ? across(
              -19,
              38,
              shade(0, 1.1),
              shine(0, 0.52),
              shine(0, 0.95),
              shine(0, 0.43),
              shade(0, 0.98),
            )
          : across(-19, 38, tone(0.36), tone(0.16), tone(0.08), tone(0.16)),
      );
      ellipse(0, 0, 19, 2.6, shade(0, 1.2));
      ellipse(0, 0.3, 17, 2.1, shine(0, 1.45));
      if (lit) glow(0, 0, -3, 43, 34, 0.39);
      glow(0, 0, 2, 26, 7, 0.63, 0.75);
    });
  rect(
    0,
    0,
    W,
    H,
    across(5, 355, tone(0.25), shade(2, 0.54), shade(1, 0.74), shade(1, 0.4)),
  );
  const line = (
    x: number,
    y: number,
    X: number,
    Y: number,
    w: number,
    ink: Paint,
  ) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(X, Y);
    g.lineWidth = w;
    g.strokeStyle = ink;
    g.stroke();
  };
  const circle = (x: number, y: number, r: number, p: Paint) =>
    ellipse(x, y, r, r, p);
  const ring = (x: number, y: number, r: number, w: number, p: Paint) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.lineWidth = w;
    g.strokeStyle = p;
    g.stroke();
  };
  const rod = (x: number, y: number, h: number, w = 3) =>
    rect(x, y, w, h, across(x, w, tone(0.18), tone(0.52), tone(0.09)), 0.8);
  const bulb = (x: number, y: number, r = 6, i = 0) => {
    circle(
      x,
      y,
      r,
      down(y - r, 2 * r, shine(i, 1.4), shine(i, 0.75), shade(i, 1.16)),
    );
    glow(i, x, y, 4 * r, 4 * r, 0.86, 0.38);
    glow(i, x, y, r * 1.5, r * 1.5, 0.54, 0.75);
  };
  const globe = (x: number, y: number, r = 12) => {
    rect(x - 0.75, 0, 1.5, y, tone(0.09));
    rect(x - 3, y - r - 4, 6, 8, tone(0.19), 2);
    bulb(x, y, r);
  };
  const sconce = (x: number, y: number) => {
    glow(0, x, y - 13, 41, 63, 0.84);
    glow(0, x, y + 23, 54, 77, 0.88);
    rect(
      x - 6,
      y - 9,
      12,
      19,
      across(x - 6, 12, tone(0.16), tone(0.48), tone(0.13)),
      2,
    );
    for (const z of [-9, 9]) {
      ellipse(x, y + z, 5, 1.2, shine(0, 1.1));
      glow(0, x, y + z, 13, 6, 0.9);
    }
  };
  const wall = (floor = 146, lit = true) => {
    rect(
      0,
      0,
      360,
      floor,
      down(
        0,
        floor,
        shade(1, 0.46),
        shade(1, 1.02),
        shade(1, 0.71),
        tone(0.35),
      ),
    );
    if (lit) {
      glow(1, 270, 65, 153, 143, 0.69, 0.1);
      glow(2, 137, 79, 104, 110, 0.69, 0.12);
    }
    rect(
      0,
      floor - 4,
      360,
      5,
      down(floor - 4, 5, tone(0.58), tone(0.36), tone(0.12)),
    );
    rect(
      0,
      floor,
      360,
      176 - floor,
      down(floor, 176 - floor, tone(0.26), tone(0.57), tone(0.31)),
    );
    for (let x = 33; x < 500; x += 51)
      line(x, floor, x + (x - 215) * 0.55, 176, 0.8, shadow(0.21));
    spot(250, 159, 139, 13, black, 0.51);
  };
  const slats = (x: number, w: number, h = 145) => {
    rect(x, 0, w, h, across(x, w, tone(0.1), tone(0.54), tone(0.27)));
    for (let i = x; i < x + w; i += 5) {
      rect(i, 0, 1.6, h, shadow(0.45));
      rect(i + 1.5, 0, 0.6, h, linen(0.14));
    }
  };
  const rug = (x: number, y: number, w: number, h: number) => {
    ellipse(x, y, w, h, down(y - h, h * 2, tone(0.52), tone(0.35)));
    ellipse(x, y, w - 5, h - 1.4, tone(0.29));
    ellipse(x, y, w - 11, h - 2.7, tone(0.44));
    spot(x, y - 2, w * 0.85, h, black, 0.38);
  };
  const windowView = (x: number, y: number, w: number, h: number) => {
    rect(x - 3, y - 3, w + 6, h + 6, tone(0.13), 1);
    rect(
      x,
      y,
      w,
      h,
      down(y, h, shade(2, 0.51), shine(2, 0.43), shade(2, 0.91)),
    );
    glow(2, x + w * 0.55, y + h * 0.67, w, w, 0.65, 0.4);
    circle(x + w * 0.65, y + h * 0.35, w * 0.092, color(white, 0.27 + 0.6 * c));
    move(x, y, 1, () => {
      g.scale(w / 100, h / 100);
      path("M0 59 L26 45 L48 61 L68 50 L100 65 V100 H0Z", shade(2, 0.74));
      path("M0 56 Q23 73 50 70 T100 61 V100 H0Z", shade(2, 0.46));
      path("M0 81 Q40 68 65 79 T100 79 V100 H0Z", shade(2, 0.24));
    });
    rect(x + w * 0.43, y, 2, h, tone(0.09));
    rect(x, y + h * 0.68, w, 2, tone(0.17));
    rect(x - 6, y + h, w + 12, 3, tone(0.59));
    rect(x - 4, y + h + 3, w + 8, 2, shadow(0.25));
  };
  const shelf = (x: number, y: number, w: number, h: number, n = 3) => {
    rect(x, y, w, h, tone(0.12));
    const row = h / n;
    for (let j = 0; j < n; j++) {
      const top = y + row * j;
      rect(
        x + 3,
        top + 3,
        w - 6,
        row - 4,
        down(top + 3, row, shade(2, 1.1), shade(2, 0.53), tone(0.2)),
      );
      rect(x + 4, top + 3, w - 8, 1, shine(2, 0.55));
      glow(2, x + w / 2, top + 4, w * 0.66, 24, 0.55);
      for (let k = 0; k < Math.floor((w - 11) / 6); k++) {
        const height = row * (0.35 + (0.44 * ((k * 7 + j * 9) % 11)) / 10);
        move(
          x + 6 + k * 6,
          top + row - 2,
          1,
          () => {
            rect(
              0,
              -height,
              5.5,
              height,
              tone(0.15 + ((k * 13 + j * 4) % 8) * 0.09),
              0.6,
            );
            rect(0.5, -height + 2, 4.3, 1, linen(0.24));
            if (k % 3 === 0) rect(0.5, -3, 4, 1, shadow(0.32));
          },
          k === 2 && j % 2 ? -0.25 : 0,
        );
      }
      rect(x, top + row - 2, w, 3, tone(0.16));
      rect(x, top + row - 2, w, 0.7, tone(0.54));
    }
  };
  const vase = (x: number, y: number, s = 1) =>
    move(x, y, s, () => {
      for (let j = -2; j <= 2; j++) {
        const ex = 12 * j,
          ey = -45 + 4 * Math.abs(j);
        line(0, -12, ex, ey, 0.85, tone(0.12));
        ellipse(ex, ey, 3.8, 9, tone(0.18 + j * 0.05), j * 0.54);
        ellipse(ex * 0.61 - 3, ey * 0.77, 3, 6, tone(0.12), -1);
      }
      path(
        "M-5 -21 H5 L4 -17 C14 -13 14 -4 7 0 H-7 C-14 -4 -14 -13 -4 -17Z",
        across(-12, 24, tone(0.97), tone(0.6), tone(0.18)),
      );
    });
  const arch = (x: number, y: number, w: number, h: number, ink: Paint) =>
    move(x, y, 1, () => {
      const r = w / 2;
      g.beginPath();
      g.moveTo(0, h);
      g.lineTo(0, r);
      g.arc(r, r, r, Math.PI, 2 * Math.PI);
      g.lineTo(w, h);
      g.closePath();
      g.fillStyle = ink;
      g.fill();
    });
  return {
    light,
    air,
    glowTone,
    tone,
    shade,
    shine,
    shadow,
    linen,
    base,
    rect,
    path,
    ellipse,
    stops,
    down,
    across,
    spot,
    move,
    glow,
    plant,
    print,
    pillow,
    dome,
    line,
    circle,
    ring,
    rod,
    bulb,
    globe,
    sconce,
    wall,
    slats,
    rug,
    windowView,
    shelf,
    vase,
    arch,
    a,
    c,
    black,
    white,
    g,
    color,
    hues,
    W,
    H,
  };
}
export type Brushes = ReturnType<typeof brushes>;
