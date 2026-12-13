import type { Brushes } from "./brushes";

export function laundry(brush: Brushes) {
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
    pillow,
    circle,
    ring,
    globe,
    wall,
    slats,
    black,
  } = brush;
  wall();
  slats(111, 47);
  rect(159, 0, 201, 37, down(0, 37, tone(0.32), tone(0.68)));
  for (let x = 160; x < 360; x += 45) rect(x, 0, 1, 37, tone(0.19));
  rect(159, 36, 201, 4, tone(0.15));
  rect(160, 40, 200, 1.5, shine(1, 0.98));
  for (let x = 161; x < 360; x += 15) rect(x, 41, 0.7, 32, shadow(0.22));
  glow(1, 243, 42, 129, 48, 0.8, 0.5);
  plant(178, 73, 0.59);
  for (let i = 0; i < 3; i++) {
    rect(
      196 + i,
      66 - 6 * i,
      36 - i * 2,
      7,
      down(66 - i * 6, 7, tone(1.38), tone(0.8)),
      3,
    );
    rect(218, 66 - i * 6, 2, 7, shadow(0.21));
  }
  for (const x of [282, 296, 312]) {
    rect(x, 54, 11, 19, tone(x === 296 ? 0.62 : 1.08), 3);
    rect(x + 3, 49, 5, 7, tone(0.26));
    rect(x + 2, 59, 7, 8, shade(2, 0.51), 1);
  }
  rect(156, 73, 197, 6, down(73, 6, shade(0, 1), tone(0.31)));
  spot(245, 151, 116, 9, black, 0.62);
  for (const x of [176, 251]) {
    rect(x, 79, 73, 71, across(x, 73, tone(0.66), tone(1.05), tone(0.82)), 3);
    rect(x + 2, 80, 69, 13, down(80, 14, tone(0.84), tone(1.16)));
    rect(x + 5, 83, 19, 7, tone(0.72), 1.5);
    circle(x + 36, 86, 5.4, tone(0.29));
    circle(x + 36, 86, 4.2, tone(1.14));
    rect(x + 49, 82, 19, 8, tone(0.12), 1);
    rect(x + 57, 85, 7, 2, shine(2, 0.5));
    circle(x + 36, 120, 26, tone(0.52));
    ring(x + 36, 120, 24, 3, tone(1.35));
    circle(x + 36, 120, 22, down(98, 44, tone(0.33), tone(0.07), tone(0.31)));
    move(x + 36, 120, 1, () => {
      path(
        "M-18 -8 Q-14 -19 0 -19 L12 -16 Q-11 -10 -13 11 Q-18 7 -18 -8Z",
        linen(0.19),
      );
      path("M-16 7 Q-7 0 1 6 T17 7 Q0 32 -16 7Z", tone(0.37));
    });
  }
  globe(116, 45, 17);
  glow(0, 157, 77, 89, 128, 0.53);
  path(
    "M111 113 H178 L170 156 H118Z",
    across(111, 67, tone(0.29), tone(0.67), tone(0.31)),
  );
  for (let j = 0; j < 8; j++)
    rect(112 + j, 115 + j * 5, 63 - j * 2, 1.3, shadow(0.33));
  ellipse(144, 113, 33, 5, tone(0.14));
  pillow(129, 103, 0.67, -0.13, 0.88, true);
}
