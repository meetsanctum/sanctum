import type { Brushes } from "./brushes";

export function kidsRoom(brush: Brushes) {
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
    dome,
    line,
    circle,
    ring,
    rod,
    bulb,
    wall,
    rug,
  } = brush;
  wall(148);
  glow(2, 243, 56, 127, 112, 0.68, 0.18);
  rect(123, 14, 44, 99, tone(0.21), 2);
  for (let i = 0; i < 3; i++) {
    const bot = 43 + 32 * i;
    rect(125, bot - 27, 40, 27, down(bot - 27, 27, tone(0.93), tone(0.36)));
    for (let j = 0; j < 6; j++) {
      const h = 13 + ((i * 6 + j * 7) % 11);
      rect(
        127 + j * 6,
        bot - h,
        5,
        h,
        shade(j % 3, 0.57 + (j % 3) * 0.18),
        0.4,
      );
    }
  }
  for (let j = 0; j < 28; j++) {
    const x = 181 + ((j * 73) % 163),
      y = 12 + ((j * 33) % 63);
    circle(x, y, 0.55 + (j % 3) * 0.39, linen(0.66));
    if (j % 4 === 0) {
      line(x - 3, y, x + 3, y, 0.7, linen(0.8));
      line(x, y - 3, x, y + 3, 0.7, linen(0.8));
    }
  }
  circle(247, 66, 13, down(53, 26, shade(0, 1.42), shade(0, 0.62)));
  move(
    247,
    66,
    1,
    () => {
      path("M-13 -3 C-38 -1 -17 9 9 5 Q34 1 13 -3", null, tone(1.49), 2.4);
    },
    -0.37,
  );
  circle(268, 49, 4, shade(2, 1.43));
  rug(225, 155, 102, 16);
  rect(
    181,
    115,
    138,
    26,
    across(181, 138, tone(0.48), tone(0.82), tone(0.37)),
    4,
  );
  for (const x of [178, 317]) rod(x, 84, 67, 6);
  rect(180, 98, 142, 27, down(98, 27, tone(1.28), tone(0.71)), 7);
  pillow(278, 89, 0.9, 0.08, 1.04, true);
  pillow(260, 93, 0.72, -0.18, 0.51);
  rect(182, 101, 90, 29, down(101, 29, shade(2, 1.24), shade(2, 0.64)), 5);
  for (let i = 0; i < 7; i++) rect(190 + 11 * i, 103, 3, 27, linen(0.16), 1);
  rect(178, 131, 145, 8, down(131, 8, tone(0.9), tone(0.44)), 2);
  for (let j = 0; j < 2; j++) {
    const ink = j ? tone(0.86) : tone(0.22);
    const width = j ? 3 : 6;
    path("M181 131 V74 L249 17 L320 74 V131", null, ink, width);
  }
  for (let j = 0; j < 13; j++)
    bulb(185 + j * 11, 26 + Math.abs(j - 6) * 8.6, 2.15);
  glow(0, 179, 91, 68, 77, 0.66);
  rect(124, 119, 46, 31, tone(0.39), 3);
  rect(123, 117, 48, 4, tone(0.77), 2);
  circle(147, 130, 2, tone(1.06));
  rod(151, 96, 19);
  dome(152, 97, 13, true);
  move(192, 138, 0.92, () => {
    path("M-10 5 L-16 14 V-2 L-8 -11 M10 5 L16 14 V-2 L8 -11", shade(2, 1));
    path(
      "M0 -33 Q15 -21 8 9 H-8 Q-15 -21 0 -33",
      across(-10, 20, tone(0.87), tone(1.46), tone(0.68)),
    );
    path("M-8 -22 Q-6 -28 0 -33 Q6 -28 8 -22Z", shade(2, 1));
    circle(0, -12, 5, tone(0.2));
    circle(0, -12, 3, shade(1, 1.33));
  });
  circle(298, 145, 12, across(286, 24, shade(0, 1.25), shade(1, 0.71)));
  ring(298, 145, 9, 1.8, linen(0.4));
}
