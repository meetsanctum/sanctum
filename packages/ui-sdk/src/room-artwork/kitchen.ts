import type { Brushes } from "./brushes";

export function kitchen(brush: Brushes) {
  const {
    glowTone,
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
    dome,
    a,
    black,
    white,
    color,
    hues,
  } = brush;
  // Three independent sources wash the counter, island and pendant shades.
  rect(
    105,
    0,
    255,
    174,
    down(0, 174, shade(1, 0.53), shade(1, 0.95), shade(1, 0.42)),
  );
  for (let x = 101; x < 365; x += 11) rect(x, 40, 0.8, 57, shadow(0.09));
  for (let y = 42; y < 105; y += 22) rect(101, y, 259, 0.8, shadow(0.1));
  glow(1, 228, 47, 199, 63, 1, 0.25);
  rect(86, 0, 274, 44, down(0, 44, tone(0.29), tone(0.46)));
  for (let x = 94; x < 360; x += 53) {
    rect(x, 0, 1, 44, tone(0.14));
    rect(x + 1, 0, 0.55, 44, linen(0.09));
  }
  rect(95, 42, 265, 4, tone(0.13));
  rect(100, 46, 260, 1.3, shine(1, 1.1));
  glow(1, 226, 48, 172, 15, 0.66, 0.7);
  rect(277, 0, 83, 85, tone(0.12));
  rect(
    280,
    0,
    80,
    85,
    down(0, 85, shade(1, 0.77), shade(1, 0.33), shade(1, 0.68), shade(1, 0.24)),
  );
  for (let j = 0; j < 4; j++) {
    rect(288, 27 + j * 2.2, 25, 3, tone(0.82 - j * 0.09), 1.5);
    rect(
      321 + j * 8,
      16 + (j % 2) * 4,
      6,
      21 - (j % 2) * 4,
      tone(0.19 + j * 0.13),
      1.8,
    );
  }
  rect(279, 36, 81, 4, tone(0.14));
  rect(281, 40, 79, 1, shine(1, 0.61));
  glow(1, 315, 44, 54, 26, 0.74);
  rect(278, 81, 82, 4, tone(0.16));
  rect(281, 58, 15, 23, tone(0.29), 5);
  rect(285, 52, 7, 14, tone(0.29), 2);
  ellipse(310, 73, 8, 8, tone(0.55));
  rect(306, 62, 8, 11, tone(0.55), 2);
  plant(344, 81, 0.64);
  rect(115, 93, 245, 4, tone(0.94));
  rect(127, 97, 233, 60, down(97, 60, tone(0.17), tone(0.4)));
  for (let i = 0; i < 5; i++) rect(i * 51 + 144, 97, 1, 56, tone(0.1));
  rect(146, 0, 23, 98, across(146, 23, tone(0.1), tone(0.3)));
  rect(165, 0, 3, 93, tone(0.12));
  rect(175, 69, 15, 24, tone(0.42), 3);
  rect(181, 62, 4, 7, tone(0.42), 2);
  rect(186, 77, 11, 16, tone(0.17), 1);
  rect(184, 75, 15, 3, tone(0.3), 1);
  path("M248 94 V75 Q248 62 259 64 Q266 65 266 74", null, tone(0.07), 2.3);
  path("M248 78 H254 V73", null, tone(0.14), 1.7);
  rect(283, 83, 10, 10, tone(0.21), 1);
  rect(295, 86, 9, 7, tone(0.52), 1);
  rect(0, 148, 360, 28, down(148, 28, tone(0.16), tone(0.34)));
  spot(220, 164, 164, 22, black, 0.66);
  rect(
    143,
    116,
    184,
    46,
    across(143, 184, shade(2, 0.39), shade(2, 0.68), shade(2, 0.31)),
  );
  for (let x = 145; x < 327; x += 4) rect(x, 117, 1.65, 45, shadow(0.38));
  rect(327, 111, 14, 51, tone(0.12));
  rect(143, 116, 184, 2, shine(2, 1.1));
  glow(2, 232, 120, 139, 40, 0.82, 0.2);
  path("M150 103 H342 L327 113 H134 Z", down(103, 10, tone(0.78), tone(1.05)));
  rect(134, 113, 193, 4, down(113, 4, tone(0.71), tone(0.38)));
  path("M327 113 L342 103 V108 L327 117Z", tone(0.33));
  for (let x of [203, 266]) {
    glow(0, x, 96, 48, 69, 0.52, 0.36);
    spot(x, 108, 40, 4, glowTone(0, 0.96), 0.73 * a);
    rect(x - 0.75, -1, 1.5, 40, tone(0.055));
    rect(x - 2.5, 25, 5, 11, tone(0.09), 1);
    dome(x, 48, 19, false);
    path(
      "M" + (x - 17) + " 49 l-20 58 h74 l-20 -58Z",
      down(48, 60, color(hues[0]!, 0.17 * a), color(white, 0.035 * a)),
    );
  }
  plant(306, 108, 0.78, -1);
  ellipse(236, 105, 14, 2.3, tone(0.45));
  for (let i = 0; i < 4; i++)
    ellipse(226 + i * 6, 102 + (i % 2), 4.8, 4.7, shade(0, 0.6 + i * 0.16));
  path("M220 103 Q224 112 236 110 Q248 111 251 103Z", tone(0.17));
  for (const x of [204, 269]) {
    ellipse(x, 168, 24, 4, shadow(0.74));
    path(
      "M" + (x - 16) + " 168 l5 -35 h22 l4 35 M" + (x - 14) + " 154 h27",
      null,
      tone(0.08),
      2.6,
    );
    ellipse(x, 135, 17, 4, tone(0.08));
    ellipse(x, 133, 17, 3.5, tone(0.44));
    rect(
      x - 16,
      121,
      32,
      13,
      across(x - 16, 32, tone(0.21), tone(0.31), tone(0.18)),
      4,
    );
    rect(x - 14, 121, 28, 0.8, linen(0.17));
  }
}
