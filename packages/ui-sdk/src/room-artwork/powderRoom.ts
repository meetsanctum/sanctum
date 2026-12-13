import type { Brushes } from "./brushes";

export function powderRoom(brush: Brushes) {
  const {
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
    glow,
    plant,
    circle,
    globe,
    wall,
    slats,
    rug,
  } = brush;
  wall(146);
  slats(306, 54);
  for (let x = 96; x < 306; x += 19) rect(x, 65, 1, 80, shadow(0.14));
  for (let y = 66; y < 146; y += 20) rect(100, y, 207, 0.85, shadow(0.13));
  rect(98, 64, 210, 2, tone(0.47));
  glow(2, 178, 55, 93, 90, 0.68, 0.19);
  glow(0, 271, 40, 71, 86, 0.94, 0.36);
  rect(226, 13, 58, 69, shade(0, 1.36), 20);
  rect(228, 15, 54, 65, tone(0.21), 19);
  rect(
    230,
    17,
    50,
    61,
    across(230, 50, shade(2, 0.56), shade(1, 1.05), shade(2, 0.73)),
    18,
  );
  path("M233 32 Q236 21 246 20 L279 60 Q278 68 270 74Z", linen(0.15));
  rect(274, 20, 2, 42, linen(0.12));
  globe(298, 47, 9);
  rect(144, 24, 58, 41, tone(0.23), 1);
  rect(146, 26, 54, 37, tone(1.24));
  rect(151, 31, 44, 27, tone(0.76));
  circle(173, 44, 11, shade(2, 0.55));
  path("M152 52 Q169 35 185 48 L195 44 V58 H152Z", tone(0.35));
  rect(125, 67, 96, 4, tone(0.34), 1);
  plant(134, 67, 0.51);
  rect(150, 78, 46, 29, across(150, 46, tone(0.74), tone(1.18), tone(0.82)), 3);
  rect(150, 78, 46, 3, tone(1.3), 1);
  rect(165, 82, 15, 3, tone(0.55), 1);
  ellipse(175, 147, 38, 5, shadow(0.41));
  path(
    "M146 104 H205 Q203 123 191 128 L194 143 Q178 147 154 143 L156 123 Q147 118 146 104Z",
    across(146, 59, tone(0.81), tone(1.32), tone(0.72)),
  );
  ellipse(175.5, 106, 30.5, 8, tone(0.81));
  ellipse(175, 104, 31, 7.6, tone(1.39));
  ellipse(176, 104, 22, 4.9, tone(0.48));
  ellipse(176, 105, 18, 3.4, tone(0.7));
  rect(
    221,
    99,
    83,
    33,
    across(221, 83, tone(0.36), tone(0.66), tone(0.24)),
    1.5,
  );
  for (let x = 224; x < 303; x += 4) rect(x, 102, 1.25, 29, shadow(0.26));
  rect(217, 96, 91, 5, tone(1.21), 1);
  rect(226, 131, 75, 1.4, shine(0, 0.7));
  glow(0, 263, 137, 68, 21, 0.8);
  path(
    "M234 87 H276 Q274 98 266 98 H244 Q235 97 234 87Z",
    down(87, 11, tone(1.32), tone(0.75)),
  );
  ellipse(255, 87, 21, 2, tone(0.66));
  path("M278 95 V76 H267 V79", null, tone(0.07), 2.4);
  rect(288, 85, 7, 11, tone(0.41), 1.5);
  rect(291, 82, 2, 5, tone(0.12));
  rect(288, 81, 6, 1.5, tone(0.13));
  rect(308, 68, 39, 3, tone(0.22));
  rect(315, 69, 24, 38, across(315, 24, tone(1.26), tone(0.81), tone(0.64)), 2);
  rect(315, 101, 24, 1, tone(0.52));
  rug(244, 157, 62, 10);
}
