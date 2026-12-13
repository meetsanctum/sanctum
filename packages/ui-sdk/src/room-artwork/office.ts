import type { Brushes } from "./brushes";

export function office(brush: Brushes) {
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
    spot,
    move,
    glow,
    plant,
    dome,
    circle,
    rod,
    wall,
    windowView,
    shelf,
    a,
    black,
    color,
    hues,
  } = brush;
  wall();
  shelf(87, 0, 70, 142, 4);
  windowView(278, -5, 86, 97);
  glow(1, 241, 82, 95, 86, 0.75, 0.04);
  glow(0, 176, 68, 61, 68, 0.9, 0.22);
  rect(144, 103, 203, 7, down(103, 7, tone(0.97), tone(0.24)));
  for (let i of [151, 332]) rod(i, 110, 45, 6);
  rect(288, 110, 40, 37, tone(0.23), 1.5);
  for (let i of [120, 133]) {
    rect(288, i, 40, 1, shadow(0.56));
    rect(304, i - 6, 9, 1.4, tone(0.7));
  }
  rect(145, 110, 142, 1, shine(1, 0.46));
  glow(1, 220, 124, 85, 22, 0.53);
  rod(238, 85, 17, 5);
  rect(227, 101, 28, 2, tone(0.18), 1);
  rect(201, 41, 86, 52, tone(0.09), 4);
  rect(
    204,
    44,
    80,
    45,
    down(44, 45, shade(2, 0.83), shine(2, 0.6), tone(0.71)),
    2,
  );
  circle(262, 60, 7, linen(0.69));
  path("M204 73 L224 60 L242 74 L256 67 L284 79 V89 H204Z", shade(2, 0.43));
  path("M204 76 Q223 83 250 77 L268 72 L284 81 V89 H204Z", tone(0.23));
  rect(217, 101, 44, 2, tone(0.12));
  ellipse(272, 102, 6, 1.6, tone(0.17));
  path("M165 102 L156 73 L180 58", null, tone(0.09), 3);
  circle(156, 73, 3.4, tone(0.23));
  ellipse(164, 102, 12, 2, tone(0.14));
  move(183, 67, 0.65, () => dome(0, 0, 19, false), -0.44);
  path(
    "M172 72 L166 103 H220 L194 63Z",
    down(65, 38, color(hues[0]!, 0.54 * a), linen(0.01)),
  );
  glow(0, 189, 93, 39, 33, 0.8);
  plant(317, 103, 0.69, -1);
  rect(291, 93, 9, 10, tone(0.78), 2);
  ellipse(301, 97, 2.7, 3, tone(0.74));
  ellipse(301, 97, 1.5, 2, tone(0.41));
  spot(225, 160, 56, 6, black, 0.72);
  rod(221, 122, 36, 6);
  path("M195 161 L224 154 L251 161 M224 154 V164", null, tone(0.14), 3);
  for (let x of [195, 224, 251]) circle(x, 163, 3, tone(0.081));
  rect(197, 118, 54, 10, tone(0.1), 5);
  path("M193 120 V104 H202 M254 120 V104 H246", null, tone(0.12), 3);
  rect(201, 78, 45, 43, across(201, 45, tone(0.32), tone(0.13), tone(0.08)), 9);
  for (let i = 83; i < 115; i += 3) rect(207, i, 32, 0.6, linen(0.08));
}
