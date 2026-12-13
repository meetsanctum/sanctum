import type { Brushes } from "./brushes";

export function outside(brush: Brushes, terrace: boolean) {
  const {
    light,
    tone,
    shade,
    shine,
    shadow,
    linen,
    rect,
    path,
    ellipse,
    down,
    across,
    spot,
    move,
    glow,
    plant,
    pillow,
    line,
    circle,
    bulb,
    black,
    white,
    color,
  } = brush;
  rect(
    0,
    0,
    360,
    176,
    down(0, 133, shade(2, 0.53), shade(2, 1.22), shade(1, 0.95), tone(0.18)),
  );
  glow(2, 241, 55, 158, 103, 0.48, 0.19);
  circle(282, 46, 13, color(white, 0.74));
  glow(2, 282, 46, 39, 39, 0.5, 0.6);
  for (let j = 1; j <= 72; j++)
    circle(
      (j * 173) % 357,
      ((j * j + 10) * 17) % 72,
      j % 3 ? 0.55 : 0.91,
      linen(0.4),
    );
  path(
    "M47 81 L103 54 L148 78 L181 49 L224 77 L251 62 L284 79 L316 59 L360 78 V130 H47Z",
    shade(2, 0.54),
  );
  path(
    "M68 105 Q127 67 194 88 Q220 89 269 77 T360 93 V137 H68Z",
    shade(2, 0.26),
  );
  const tree = (x: number, y: number, s: number, i: number) =>
    move(x, y, s, () => {
      path(
        "M-4 0 Q-1 -17 -4 -32 L-23 -53 L-17 -51 L-3 -38 L-6 -76 H-1 L2 -42 L17 -65 L21 -61 L6 -34 L2 -20 L5 0",
        tone(0.07),
      );
      let seed = 2421 + x;
      const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (const [u, v, size] of [
        [-13, -51, 18],
        [17, -59, 23],
        [-15, -73, 18],
        [5, -83, 20],
        [0, -66, 22],
      ] as const) {
        circle(u, v, size * 0.8, shade(i, 0.08));
        for (let k = 0; k < 78; k++) {
          const th = random() * 6.28,
            rad = size * Math.sqrt(random());
          const X = u + Math.cos(th) * rad,
            Y = v + Math.sin(th) * rad * 0.91;
          ellipse(
            X,
            Y,
            1.1 + random() * 2.6,
            1.6 + random() * 3.1,
            shade(i, 0.041 + random() * 0.12),
            th,
          );
        }
      }
      glow(i, 0, -33, 43, 49, 0.43);
      for (let j = 0; j < 15; j++) {
        const X = random() * 54 - 27,
          Y = -43 - 43 * random();
        circle(X, Y, 1, color(white, 0.43));
        glow(0, X, Y, 5, 5, 0.56);
      }
    });
  if (terrace) {
    tree(352, 133, 1.27, 1);
    tree(133, 119, 0.94, 0);
    rect(86, 97, 274, 4, tone(0.19));
    for (let x = 112; x < 348; x += 32) rect(x, 98, 2, 42, tone(0.13));
    rect(
      0,
      134,
      360,
      42,
      down(134, 42, tone(0.13), shade(0, 0.52), tone(0.24)),
    );
    for (let y = 137; y < 176; y += 6) rect(47, y, 313, 1.4, shadow(0.4));
    rect(142, 0, 8, 145, tone(0.09));
    rect(331, 0, 9, 142, tone(0.09));
    rect(92, 4, 267, 9, tone(0.08));
    rect(89, 15, 271, 3, tone(0.23));
    path("M100 24 Q186 70 247 16 Q297 62 359 16", null, tone(0.05), 1.5);
    for (const [x, y] of [
      [131, 38],
      [157, 44],
      [184, 45],
      [211, 38],
      [233, 27],
      [262, 29],
      [283, 38],
      [306, 39],
      [327, 36],
    ] as const)
      bulb(x, y, 3.1);
    rect(
      182,
      103,
      128,
      36,
      across(182, 128, tone(0.55), tone(0.32), tone(0.18)),
      6,
    );
    rect(180, 126, 132, 17, tone(0.12), 3);
    for (let x of [184, 226, 268])
      rect(x, 102, 41, 27, down(102, 27, tone(0.91), tone(0.42)), 6);
    rect(184, 123, 125, 10, tone(0.68), 4);
    pillow(190, 105, 0.71, -0.18, 0.29);
    pillow(279, 104, 0.8, 0.14, 0.38);
    plant(331, 147, 1.24, -1);
    plant(157, 148, 0.76);
    spot(237, 152, 85, 10, black, 0.78);
    rect(213, 141, 47, 15, tone(0.16));
    ellipse(236, 141, 33, 4, tone(0.82));
    rect(232, 123, 10, 17, shade(0, 0.87), 2);
    bulb(237, 127, 3.2);
    glow(0, 237, 133, 56, 44, 0.85);
    rect(155, 140, 15, 14, shade(0, 0.86));
    bulb(163, 140, 4);
  } else {
    rect(
      0,
      111,
      360,
      65,
      down(111, 65, shade(1, 0.14), shade(1, 0.62), shade(1, 0.13)),
    );
    tree(125, 121, 1.29, 1);
    tree(164, 120, 0.86, 1);
    tree(334, 123, 1.04, 0);
    for (let j = 0; j < 18; j++) {
      const x = 95 + j * 16;
      ellipse(
        x,
        116,
        14 + 4 * Math.sin(j),
        12 + 6 * Math.cos(j * 3),
        shade(1, 0.13 + 0.11 * (j % 3)),
      );
    }
    path(
      "M208 176 Q304 155 245 141 Q201 129 254 112 H269 Q234 130 273 137 Q325 152 297 176Z",
      shade(0, 0.6),
    );
    for (let y of [116, 120, 127, 138, 150, 166])
      line(201, y, 327, y, 1, shadow(0.31));
    for (let [x, y, s] of [
      [294, 121, 0.6],
      [213, 131, 0.82],
      [319, 154, 1.2],
      [165, 155, 1.25],
    ] as const) {
      move(x, y, s, () => {
        spot(0, 1, 40, 8, light(0), 0.8);
        rect(-3, -23, 6, 23, tone(0.08), 1);
        rect(-4, -21, 8, 7, shine(0, 1.2));
        rect(-5, -24, 10, 3, tone(0.09), 1);
        glow(0, 0, -18, 23, 25, 1.03);
        glow(0, 0, 0, 40, 13, 0.73);
      });
    }
    for (let j = 0; j < 59; j++) {
      const x = 124 + ((j * 41) % 229),
        y = 124 + ((j * 19) % 49);
      if (x > 195 && x < 320) continue;
      ellipse(
        x,
        y,
        2.9,
        10,
        shade(1, 0.17 + 0.12 * (j % 4)),
        Math.sin(j) * 1.1,
      );
    }
    glow(1, 192, 123, 46, 48, 0.49);
  }
}
