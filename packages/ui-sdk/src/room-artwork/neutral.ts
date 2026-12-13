import type { Brushes } from "./brushes";

export function neutral(brush: Brushes) {
  const {
    tone,
    shade,
    shine,
    shadow,
    rect,
    path,
    ellipse,
    down,
    across,
    spot,
    glow,
    plant,
    line,
    rod,
    wall,
    rug,
    black,
  } = brush;
  // A quiet interior corner, with no view outdoors or specific room function.
  wall(144, false);
  rect(
    0,
    0,
    281,
    140,
    across(0, 281, tone(0.24), shade(2, 0.68), shade(1, 0.91)),
  );
  path(
    "M281 0 H360 V165 L281 144Z",
    across(281, 79, shade(1, 0.72), shade(1, 0.44)),
  );
  path("M0 0 H360 L281 13 H0Z", tone(0.43));
  line(0, 13, 281, 13, 1.7, shade(1, 1.2));
  line(281, 13, 360, 0, 1.6, shade(1, 0.97));
  line(281, 140, 360, 160, 5, shade(1, 0.41));
  line(281, 144, 360, 165, 1.5, tone(0.13));
  glow(1, 230, 20, 137, 117, 0.66, 0.33);
  glow(2, 155, 80, 101, 119, 0.61, 0.24);
  rect(167, 34, 60, 52, shadow(0.22), 1);
  rect(165, 32, 60, 52, tone(0.22), 1);
  rect(167, 34, 56, 48, tone(1.23));
  rect(172, 39, 46, 38, tone(0.86));
  ellipse(189, 56, 11, 14, shade(2, 0.53), -0.61);
  ellipse(204, 59, 8, 13, shade(0, 0.53), 0.46);
  line(178, 65, 213, 50, 1.6, tone(0.44));
  spot(222, 150, 106, 9, black, 0.64);
  rug(229, 168, 101, 11);
  for (let x of [152, 262]) rod(x, 124, 25, 4);
  rect(
    145,
    104,
    128,
    28,
    across(145, 128, tone(0.29), tone(0.54), tone(0.37)),
    2,
  );
  rect(142, 102, 134, 5, down(102, 5, tone(0.94), tone(0.43)), 1.4);
  for (let x of [187, 230]) rect(x, 107, 1, 25, shadow(0.55));
  rect(145, 131, 128, 2, tone(0.22));
  for (let x of [166, 209, 252]) rect(x - 3, 112, 6, 1.4, tone(0.2), 0.7);
  rect(166, 98, 28, 4, tone(0.23));
  rect(164, 95, 28, 3, tone(1.11));
  rect(168, 92, 25, 3, tone(0.5));
  ellipse(202, 99, 10, 3, tone(0.65));
  ellipse(202, 98, 10, 1.7, tone(0.39));
  glow(0, 245, 72, 76, 92, 0.89, 0.35);
  ellipse(245, 101, 12, 1.6, tone(0.21));
  ellipse(245, 91, 8, 11, across(237, 16, tone(0.59), tone(1.07), tone(0.38)));
  path(
    "M232 60 H258 L264 82 H226Z",
    across(
      226,
      38,
      shade(0, 0.98),
      shine(0, 0.84),
      shine(0, 1.1),
      shade(0, 1.03),
    ),
  );
  ellipse(245, 82, 19, 1.9, shine(0, 1.1));
  glow(0, 245, 84, 48, 29, 0.72, 0.43);
  plant(313, 154, 1.72, -1);
  spot(314, 154, 32, 4, black, 0.38);
}
