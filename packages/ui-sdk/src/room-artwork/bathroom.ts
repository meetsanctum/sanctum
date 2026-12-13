import type { Brushes } from "./brushes";

export function bathroom(brush: Brushes) {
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
    glow,
    plant,
    circle,
    bulb,
    globe,
    wall,
    slats,
    rug,
    black,
  } = brush;
  wall(143);
  for (let i = 84; i < 360; i += 26) rect(i, 0, 0.7, 143, shadow(0.18));
  for (let i = 12; i < 143; i += 26) rect(83, i, 280, 0.9, shadow(0.11));
  slats(311, 49);
  glow(0, 184, 55, 84, 84, 0.95, 0.21);
  circle(184, 52, 36, shine(0, 0.9));
  circle(184, 52, 33.6, tone(0.14));
  circle(
    184,
    52,
    32,
    across(152, 64, shade(2, 0.46), shade(1, 1.18), shade(2, 0.56)),
  );
  path("M154 41 Q157 31 170 24 L207 74 Q201 80 192 83Z", linen(0.12));
  path("M174 22 L177 21 L213 65 L210 70Z", linen(0.12));
  rect(
    121,
    100,
    112,
    29,
    across(121, 112, tone(0.28), tone(0.59), tone(0.17)),
    2,
  );
  rect(121, 113, 112, 1, tone(0.15));
  rect(119, 97, 115, 4, tone(1.2));
  rect(124, 129, 103, 1, shine(2, 0.46));
  glow(2, 177, 135, 83, 21, 0.86);
  path(
    "M161 88 H205 Q203 98 194 98 H171 Q163 98 161 88",
    down(88, 10, tone(1.45), tone(0.81)),
  );
  path("M205 95 V81 H197", null, tone(0.1), 2.1);
  plant(136, 97, 0.51);
  globe(242, 39, 8);
  globe(267, 25, 6);
  rect(301, 66, 43, 3, tone(0.14));
  rect(308, 66, 26, 40, across(308, 26, tone(0.89), tone(0.58), tone(0.44)), 2);
  rect(308, 100, 26, 1, linen(0.27));
  path("M333 137 V104 Q333 91 319 94 V100", null, tone(0.12), 3);
  spot(271, 152, 90, 10, black, 0.84);
  path(
    "M201 111 Q207 147 233 150 H306 Q331 148 341 111Z",
    across(201, 140, tone(0.68), tone(1.27), tone(1.04), tone(0.49)),
  );
  ellipse(271, 111, 70, 8, tone(1.55));
  ellipse(271, 111, 65, 5.2, shade(1, 0.62));
  ellipse(267, 113, 60, 3.3, shade(1, 1.04));
  rect(229, 106, 24, 4, tone(0.32), 1);
  rect(240, 98, 7, 9, tone(0.85), 1);
  bulb(243, 97, 2.3);
  rug(180, 158, 68, 10);
}
