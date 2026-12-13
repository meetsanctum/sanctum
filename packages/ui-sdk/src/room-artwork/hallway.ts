import type { Brushes } from "./brushes";

export function hallway(brush: Brushes) {
  const {
    tone,
    shade,
    shine,
    linen,
    rect,
    path,
    ellipse,
    across,
    glow,
    plant,
    line,
    rod,
    globe,
    wall,
    slats,
    vase,
    arch,
  } = brush;
  wall(148);
  slats(111, 71);
  glow(2, 166, 102, 48, 84, 0.82);
  arch(136, 16, 69, 98, tone(0.16));
  arch(
    139,
    19,
    63,
    94,
    across(139, 63, shade(2, 0.43), shade(2, 0.91), shade(1, 0.58)),
  );
  path("M144 43 L148 33 L201 97 V109Z", linen(0.14));
  glow(0, 235, 44, 86, 83, 0.71);
  globe(223, 43, 11);
  globe(247, 25, 7);
  rect(121, 96, 106, 5, tone(0.7));
  rect(123, 100, 101, 11, tone(0.27));
  rod(128, 111, 40);
  rod(218, 111, 40);
  vase(196, 96, 0.9);
  ellipse(152, 94, 13, 2.5, tone(0.32));
  plant(157, 149, 0.57);
  rect(
    230,
    0,
    130,
    149,
    across(230, 130, tone(0.16), shade(1, 0.62), tone(0.91)),
  );
  glow(1, 306, 54, 69, 116, 0.84);
  for (let j = 0; j < 9; j++) {
    const x = 231 + j * 16,
      y = 142 - j * 13;
    rect(x, y, 18, 154 - y, tone(0.35));
    rect(x - 3, y, 22, 4, tone(0.11));
    rect(x, y + 4, 16, 1.7, shine(0, 0.83));
    glow(0, x + 8, y + 7, 17, 9, 0.78, 0.35);
    rod(x + 6, y - 52, 52, 1.45);
  }
  line(233, 94, 361, -11, 4.7, tone(0.12));
  path("M121 176 L163 149 H213 L239 176Z", tone(0.57));
  for (const y of [151, 154, 159, 165, 173])
    line(163 - (y - 149) * 1.5, y, 213 + (y - 149) * 0.96, y, 1, tone(0.29));
}
