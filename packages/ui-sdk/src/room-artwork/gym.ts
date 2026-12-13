import type { Brushes } from "./brushes";

export function gym(brush: Brushes) {
  const {
    tone,
    shade,
    shine,
    shadow,
    linen,
    rect,
    path,
    across,
    move,
    glow,
    line,
    circle,
    ring,
    sconce,
    wall,
    slats,
  } = brush;
  wall(143);
  slats(110, 53);
  slats(299, 61);
  rect(
    165,
    11,
    132,
    127,
    across(165, 132, shade(2, 0.54), shade(1, 0.95), shade(2, 0.46)),
    4,
  );
  for (let x of [165, 296]) {
    rect(x, 12, 2, 127, shine(2, 0.45));
    glow(2, x, 73, 39, 94, 0.72, 0.2);
  }
  rect(167, 11, 130, 2, shine(1, 0.83));
  glow(1, 232, 14, 113, 74, 0.61);
  path(
    "M165 70 L214 11 H229 L165 93Z M165 100 L238 11 H244 L165 109Z",
    linen(0.09),
  );
  for (let j = 0; j < 3; j++) {
    const y = 93 + j * 22;
    rect(272, y, 77, 4, tone(0.12));
    for (let x of [285, 310, 335]) {
      rect(x - 8, y - 8, 16, 3, tone(0.47));
      for (let p of [-10, 4]) rect(x + p, y - 13, 6, 13, tone(0.08), 2);
    }
  }
  for (let x of [274, 344]) rect(x, 90, 4, 59, tone(0.11));
  path("M143 164 L174 143 H268 L287 164Z", tone(0.16));
  circle(221, 116, 26, tone(0.11));
  ring(221, 116, 22, 2.5, shade(0, 1.1));
  circle(221, 116, 11, tone(0.22));
  path(
    "M174 144 L225 132 L242 70 M237 88 L195 117 L177 76 M193 115 L220 116 M174 146 L202 96 M221 122 L244 146",
    null,
    tone(0.08),
    5.7,
  );
  path("M237 88 L195 117 L177 76", null, tone(0.7), 1.1);
  rect(160, 145, 32, 5, tone(0.09), 2);
  rect(227, 145, 34, 5, tone(0.09), 2);
  rect(164, 71, 29, 7, tone(0.13), 3.5);
  path("M226 65 L239 72 L251 55 V49", null, tone(0.11), 4);
  move(242, 59, 1, () => rect(-8, -6, 16, 12, tone(0.17), 2), 0.46);
  circle(193, 118, 7, tone(0.34));
  line(193, 118, 188, 131, 2, tone(0.11));
  rect(181, 131, 14, 2, tone(0.14));
  sconce(134, 47);
  circle(310, 138, 20, across(290, 40, shade(0, 0.78), tone(0.46), tone(0.09)));
  for (let y of [131, 137, 143]) rect(292, y, 36, 1, shadow(0.18));
}
