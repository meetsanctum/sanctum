import type { Brushes } from "./brushes";

export function diningRoom(brush: Brushes) {
  const {
    tone,
    shade,
    shadow,
    linen,
    rect,
    ellipse,
    down,
    across,
    move,
    glow,
    plant,
    print,
    line,
    rod,
    bulb,
    globe,
    wall,
    slats,
    rug,
    windowView,
    vase,
  } = brush;
  wall();
  windowView(104, -3, 74, 117);
  slats(301, 59);
  print(265, 30, 41, 49);
  glow(0, 229, 59, 108, 116, 0.9, 0.23);
  for (const [x, y, r] of [
    [202, 34, 12],
    [232, 46, 15],
    [260, 26, 10],
  ] as const)
    globe(x, y, r);
  rug(237, 156, 113, 15);
  plant(340, 148, 1.63, -1);
  const chair = (x: number, y: number, s: number) =>
    move(x, y, s, () => {
      for (const j of [-14, 14]) line(j * 0.82, -26, j, 0, 2.5, tone(0.1));
      rect(-18, -30, 36, 6, tone(0.15), 3);
      for (let i = -14; i <= 14; i += 7) rod(i - 1, -58, 30, 2.1);
      rect(-20, -58, 40, 8, down(-58, 8, tone(0.59), tone(0.17)), 4);
    });
  chair(196, 142, 0.92);
  chair(277, 142, 0.92);
  rect(223, 101, 26, 51, across(223, 26, tone(0.52), tone(0.26), tone(0.11)));
  for (let i = 225; i < 248; i += 3) rect(i, 102, 1.3, 49, shadow(0.3));
  ellipse(236, 151, 28, 4, tone(0.14));
  rect(149, 96, 172, 7, down(96, 7, tone(0.59), tone(0.19)), 3);
  ellipse(235, 96, 86, 7, tone(0.98));
  ellipse(235, 95, 85, 6, shade(0, 1.1));
  vase(235, 94, 0.64);
  for (const x of [192, 278]) {
    ellipse(x, 97, 16, 2, tone(0.55));
    ellipse(x, 96.5, 14, 1.75, tone(1.35));
    line(x - 17, 96, x - 17, 85, 1, linen(0.65));
    ellipse(x - 17, 85, 3.5, 5, linen(0.38));
  }
  for (const x of [213, 257]) {
    rect(x - 1.4, 81, 3, 14, tone(1.2));
    bulb(x, 80, 1.7);
  }
  chair(184, 161, 1.12);
  chair(290, 161, 1.12);
}
