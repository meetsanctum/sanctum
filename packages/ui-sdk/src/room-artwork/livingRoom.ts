import type { Brushes } from "./brushes";

export function livingRoom(brush: Brushes) {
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
    glow,
    plant,
    print,
    pillow,
    dome,
    black,
  } = brush;
  // An oak bookcase, a reading lamp and a sofa.
  rect(
    152,
    0,
    208,
    153,
    across(152, 208, shade(1, 0.44), shade(1, 0.98), shade(1, 0.61)),
  );
  glow(1, 283, 88, 138, 136, 0.95, 0.05);
  spot(277, 1, 119, 89, black, 0.34);
  glow(0, 187, 63, 102, 130, 0.96, 0.14);
  rect(0, 0, 154, 158, tone(0.09));
  rect(75, 0, 75, 152, down(0, 152, tone(0.12), shade(2, 0.43), tone(0.05)));
  for (const shelf of [10, 57, 100, 146]) {
    rect(
      80,
      shelf,
      68,
      42,
      down(shelf, 39, shade(2, 1), shade(2, 0.4), shade(2, 0.19)),
    );
    rect(78, shelf - 4, 72, 4, tone(0.1));
    rect(85, shelf, 64, 1.5, shine(2, 0.9));
    glow(2, 124, shelf + 3, 61, 34, 0.57);
  }
  for (let j = 0; j < 7; j++) {
    const h = 16 + ((j * 9) % 17);
    rect(91 + j * 5, 53 - h, 4.5, h, tone(0.15 + 0.09 * (j % 4)));
    rect(91 + j * 5, 53 - h + 3, 4.5, 0.9, tone(0.69));
  }
  ellipse(136, 45, 6, 8, tone(0.24));
  rect(134, 34, 4, 7, tone(0.24));
  plant(114, 96, 0.56);
  rect(129, 91, 17, 5, tone(0.16));
  rect(127, 87, 17, 3, tone(0.43));
  rect(150, 0, 5, 155, across(150, 5, tone(0.22), tone(0.5)));
  for (let i = 0; i < 4; i++) rect(155 + i * 3, 0, 1.5, 152, shadow(0.22));
  rect(0, 149, 360, 27, down(149, 27, tone(0.24), tone(0.07)));
  spot(197, 159, 99, 18, light(0), 0.51);
  print(232, 19, 52, 64);
  plant(342, 132, 1.62, -1);
  rect(191, 57, 2, 96, tone(0.1));
  rect(191, 58, 0.7, 95, shade(0, 1.4));
  ellipse(192, 153, 13, 2.5, tone(0.1));
  ellipse(192, 152, 12, 1.2, tone(0.4));
  dome(192, 58, 24, true);
  glow(0, 194, 78, 62, 81, 0.52, 0.18);
  spot(279, 156, 99, 15, black, 0.92);
  rect(218, 136, 4, 21, tone(0.06));
  rect(338, 136, 4, 21, tone(0.06));
  rect(
    216,
    95,
    138,
    49,
    across(216, 138, tone(0.66), tone(0.45), tone(0.28)),
    10,
  );
  for (let x of [219, 282]) {
    rect(
      x,
      95,
      62,
      38,
      down(95, 38, tone(0.8), tone(0.53), tone(0.39), tone(0.19)),
      7,
    );
    rect(x + 5, 95, 52, 0.9, linen(0.16));
  }
  rect(212, 130, 146, 19, down(130, 19, tone(0.4), tone(0.2)), 5);
  rect(215, 126, 133, 13, down(126, 13, tone(0.67), tone(0.45), tone(0.29)), 5);
  rect(281, 127, 1, 11, shadow(0.23));
  pillow(223, 98, 1.06, -0.13, 0.86);
  pillow(248, 103, 0.86, 0.17, 0.28);
  pillow(309, 94, 1.14, 0.16, 0.71);
  rect(
    205,
    115,
    18,
    32,
    across(205, 18, tone(0.86), tone(0.49), tone(0.33)),
    6,
  );
  rect(334, 114, 22, 34, down(114, 34, tone(0.59), tone(0.35), tone(0.17)), 6);
  path(
    "M282 121 Q296 124 308 119 L315 128 L313 151 Q303 154 291 152 L290 131Z",
    down(121, 31, tone(0.55), tone(0.25), tone(0.15)),
  );
  for (let x = 292; x < 313; x += 4) rect(x, 130, 1.25, 21, shadow(0.25));
  glow(0, 202, 105, 68, 75, 0.23, 0.12);
  ellipse(201, 169, 67, 5, shadow(0.52));
  rect(
    163,
    147,
    53,
    25,
    across(163, 53, tone(0.28), tone(0.18), tone(0.07)),
    4,
  );
  ellipse(189, 147, 32, 4, tone(0.6));
  ellipse(189, 146, 32, 3.5, tone(0.88));
  rect(191, 142, 15, 3, tone(0.21));
  rect(189, 140, 17, 2, tone(0.55));
  path("M174 136 L175 144 H182 L183 136Z", tone(0.23));
  ellipse(178.5, 136, 4.5, 1, tone(0.75));
  rect(0, 165, 360, 11, down(165, 11, shadow(0), shadow(0.48)));
}
