import type { Brushes } from "./brushes";

export function nursery(brush: Brushes) {
  const {
    tone,
    shade,
    shine,
    linen,
    rect,
    path,
    ellipse,
    down,
    across,
    move,
    glow,
    pillow,
    dome,
    line,
    circle,
    rod,
    wall,
    rug,
    windowView,
  } = brush;
  wall(148);
  windowView(101, 4, 67, 108);
  glow(1, 263, 63, 109, 85, 0.9);
  for (let j = 0; j < 16; j++) {
    const x = 179 + ((j * 41) % 170),
      y = 9 + ((j * 57) % 79);
    if (x > 249 || y > 59) circle(x, y, j % 2 ? 1.1 : 1.8, linen(0.49));
  }
  circle(311, 41, 20, shine(0, 0.91));
  circle(320, 34, 19, shade(1, 1.04));
  glow(0, 309, 47, 38, 41, 0.54);
  line(233, 0, 233, 28, 1, tone(0.12));
  path("M200 35 Q233 19 266 35", null, tone(0.29), 2);
  for (let j = 0; j < 5; j++) {
    const x = 200 + j * 16.5,
      y = 49 + ((j * 11) % 18);
    line(x, 27 + Math.abs(j - 2) * 3.5, x, y, 1, tone(0.29));
    if (j % 2) circle(x, y, 5, shade(2, 1.05));
    else
      move(x, y, 0.73, () =>
        path(
          "M0 -9 L3 -3 L10 -3 L5 2 L6 9 L0 5 L-6 9 L-5 2 L-10 -3 L-3 -3Z",
          shine(0, 0.59),
        ),
      );
  }
  rect(140, 107, 53, 39, tone(0.4), 4);
  rect(138, 105, 57, 4, tone(0.82), 2);
  for (let y of [116, 132]) circle(166, y, 2.1, tone(0.76));
  rod(166, 83, 21);
  dome(167, 85, 14, true);
  glow(0, 167, 96, 55, 60, 0.75);
  rug(245, 155, 102, 15);
  rect(210, 90, 114, 41, down(90, 41, tone(0.48), tone(0.26)), 4);
  rect(212, 116, 111, 16, down(116, 16, tone(0.92), tone(0.45)), 5);
  pillow(215, 103, 0.68, -0.08, 0.91, true);
  for (let x = 204; x <= 332; x += 8) rod(x, 94, 46, 3.5);
  for (let x of [201, 327]) {
    rod(x, 83, 70, 6);
    circle(x + 3, 83, 4, shade(0, 0.98));
  }
  for (let y of [90, 135])
    rect(200, y, 134, 6, down(y, 6, tone(1.23), tone(0.62)), 2);
  path(
    "M274 90 H304 Q311 99 304 128 Q290 134 272 130 Q276 105 274 90",
    across(272, 32, shade(2, 0.7), shade(2, 1.2), shade(2, 0.66)),
  );
  move(203, 139, 1, () => {
    for (let x of [-12, 12]) circle(x, -14, 6, tone(0.59));
    circle(0, 5, 14, tone(0.46));
    circle(0, -7, 13, tone(0.83));
    ellipse(0, -3, 7, 5, tone(1.2));
    for (let x of [-5, 5]) circle(x, -10, 1.5, tone(0.1));
    circle(0, -5, 2, tone(0.12));
    for (let x of [-11, 11]) circle(x, 13, 6, tone(0.66));
  });
}
