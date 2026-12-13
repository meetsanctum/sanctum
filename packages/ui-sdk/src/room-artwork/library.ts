import type { Brushes } from "./brushes";

export function library(brush: Brushes) {
  const {
    tone,
    rect,
    ellipse,
    down,
    across,
    glow,
    plant,
    pillow,
    dome,
    circle,
    rod,
    wall,
    rug,
    shelf,
  } = brush;
  wall();
  shelf(72, -2, 88, 149, 5);
  shelf(164, -2, 80, 149, 5);
  shelf(248, -2, 97, 149, 5);
  rug(244, 156, 119, 17);
  rect(181, 56, 2.2, 95, tone(0.16));
  ellipse(182, 151, 14, 2.2, tone(0.18));
  glow(0, 181, 65, 91, 93, 0.9);
  dome(182, 60, 23, true);
  glow(0, 182, 82, 55, 64, 0.76);
  for (let x of [230, 303]) rod(x, 135, 21, 5);
  rect(
    219,
    75,
    93,
    68,
    across(219, 93, tone(0.86), tone(0.47), tone(0.23)),
    19,
  );
  rect(226, 82, 79, 50, down(82, 50, tone(0.84), tone(0.46), tone(0.24)), 16);
  for (let x of [243, 263, 284])
    for (let y of [95, 109]) circle(x, y, 1.6, tone(0.21));
  rect(221, 118, 86, 26, down(118, 26, tone(0.84), tone(0.36), tone(0.24)), 10);
  for (let x of [213, 301])
    rect(x, 105, 17, 40, down(105, 40, tone(0.92), tone(0.45), tone(0.31)), 8);
  pillow(236, 96, 0.91, 0.16, 0.25);
  ellipse(186, 126, 25, 4, tone(0.51));
  rod(184, 128, 28, 4);
  ellipse(186, 156, 12, 2, tone(0.21));
  for (let j = 0; j < 3; j++)
    rect(172 + j, 122 - j * 4, 27, 4, tone(0.38 + j * 0.25));
  plant(348, 152, 0.95, -1);
}
