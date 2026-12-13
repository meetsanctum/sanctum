import type { Brushes } from "./brushes";

export function playroom(brush: Brushes) {
  const {
    tone,
    shade,
    linen,
    rect,
    path,
    down,
    across,
    move,
    glow,
    pillow,
    line,
    circle,
    ring,
    bulb,
    globe,
    wall,
    rug,
  } = brush;
  wall();
  glow(1, 270, 74, 110, 97, 0.86);
  path("M91 0 Q175 77 247 0 M247 0 Q297 62 371 18", null, tone(0.19), 1.3);
  for (const [x, y] of [
    [126, 26],
    [148, 36],
    [171, 38],
    [194, 35],
    [217, 27],
    [270, 20],
    [292, 30],
    [315, 34],
    [337, 33],
  ] as const) {
    move(
      x,
      y,
      1,
      () => path("M-8 0 L0 16 L8 0Z", x % 2 ? shade(2, 1.08) : shade(0, 1.2)),
      Math.sin(x) * 0.28,
    );
  }
  rect(101, 83, 92, 59, tone(0.75), 2);
  for (let x of [105, 134, 163])
    for (let y of [87, 115]) {
      rect(x, y, 26, 24, tone(0.14));
      rect(x + 1, y + 6, 24, 18, x === 134 ? shade(2, 0.88) : tone(0.61), 2);
      rect(x + 8, y + 8, 9, 2, tone(0.23), 2);
    }
  globe(157, 56, 12);
  glow(0, 161, 68, 55, 55, 0.76);
  rug(255, 153, 109, 16);
  line(238, 27, 312, 148, 3.8, tone(0.18));
  line(256, 27, 185, 148, 3.8, tone(0.17));
  path(
    "M247 40 L309 145 Q274 151 191 146Z",
    across(191, 118, shade(2, 0.92), tone(1.31), tone(0.78), shade(1, 0.81)),
  );
  path(
    "M245 85 L279 148 H213Z",
    down(86, 62, tone(0.18), tone(0.49), tone(0.22)),
  );
  glow(0, 245, 119, 56, 59, 0.75);
  pillow(226, 125, 0.72, -0.16, 0.59);
  pillow(247, 125, 0.69, 0.22, 0.3);
  for (let j = 0; j < 9; j++)
    bulb(245 + (j - 4) * 10, 97 - Math.abs(j - 4) * 4, 2.3);
  for (let j = 0; j < 3; j++)
    rect(
      160 + 15 * j,
      139 - (j % 2) * 12,
      15,
      15,
      [shade(2, 0.64), tone(0.81), shade(0, 0.79)][j]!,
      2,
    );
  circle(308, 140, 16, across(292, 32, shade(0, 1), shade(2, 0.72)));
  ring(308, 140, 12, 2, linen(0.28));
}
