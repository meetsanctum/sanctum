import type { Brushes } from "./brushes";

export function bedroom(brush: Brushes) {
  const {
    air,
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
    pillow,
    dome,
    c,
    black,
    white,
    color,
  } = brush;
  // Window, headboard wash and a shaded bedside light.
  rect(
    104,
    0,
    110,
    151,
    down(0, 151, shade(2, 0.72), shine(2, 0.56), shade(2, 1), shade(2, 0.34)),
  );
  glow(2, 168, 67, 86, 90, 0.7, 0.38);
  ellipse(165, 51, 10, 10, color(white, 0.77 * c));
  path(
    "M100 70 L122 78 L150 62 L166 79 L194 64 L218 83 V139 H100Z",
    shade(2, 0.74),
  );
  path("M100 87 L144 79 L173 91 L186 90 L214 70 V146 H100Z", shade(2, 0.43));
  rect(182, 0, 2, 152, tone(0.21));
  rect(106, 87, 100, 3, tone(0.11));
  for (let x of [102, 112, 122, 132, 142, 184, 194, 204, 214]) {
    rect(
      x,
      0,
      11,
      153,
      across(
        x,
        11,
        shade(2, 0.24),
        shade(2, 0.79),
        shade(2, 0.36),
        shade(2, 0.16),
      ),
    );
  }
  rect(
    225,
    0,
    135,
    153,
    down(0, 127, shade(1, 0.38), shade(1, 0.93), tone(0.23)),
  );
  glow(1, 300, 76, 133, 103, 0.8, 0.07);
  for (let x = 226; x < 360; x += 6) {
    rect(x, 0, 1.1, 83, shadow(0.22));
    rect(x + 1.3, 0, 0.75, 83, linen(0.06));
  }
  rect(223, 80, 137, 2, shine(1, 0.9));
  glow(1, 295, 80, 136, 23, 0.78, 0.39);
  rect(215, 81, 145, 74, down(81, 64, tone(0.42), tone(0.15)));
  for (let x = 220; x < 360; x += 39) rect(x, 82, 1, 70, tone(0.19));
  glow(2, 191, 88, 94, 148, 0.43, 0.12);
  rect(0, 150, 360, 26, down(150, 26, tone(0.25), tone(0.09)));
  spot(231, 156, 98, 14, black, 0.87);
  glow(0, 211, 81, 72, 89, 0.88, 0.28);
  rect(187, 115, 48, 38, across(187, 48, tone(0.4), tone(0.25), tone(0.08)), 3);
  rect(185, 113, 52, 4, tone(0.69), 2);
  rect(188, 133, 46, 1, tone(0.13));
  rect(206, 123, 12, 1.1, shade(0, 0.97));
  rect(206, 140, 12, 1.1, shade(0, 0.82));
  rect(196, 110, 25, 3, tone(0.24));
  rect(199, 108, 23, 2, tone(0.55));
  rect(209, 87, 2, 21, shade(0, 0.64));
  ellipse(210, 107, 10, 1.2, tone(0.11));
  dome(210, 89, 17, true);
  glow(0, 210, 99, 42, 29, 0.62, 0.49);
  rect(239, 85, 124, 62, down(85, 52, tone(0.55), tone(0.3), tone(0.11)), 9);
  rect(243, 86, 124, 3, linen(0.09), 1.5);
  pillow(246, 90, 1.2, 0.06, 0.96, true);
  pillow(310, 90, 1.2, -0.04, 0.85, true);
  pillow(247, 103, 1.04, -0.04, 0.62, true);
  pillow(299, 105, 1, 0.04, 0.58, true);
  rect(232, 146, 147, 18, tone(0.09), 3);
  rect(236, 157, 5, 13, tone(0.05));
  path(
    "M226 141 Q226 125 240 121 Q257 118 274 122 Q293 125 307 121 Q330 115 362 121 V157 Q348 154 332 157 Q289 153 256 158 Q238 156 225 160Z",
    down(119, 42, tone(0.93), tone(0.72), tone(0.4), tone(0.26)),
  );
  path(
    "M240 121 Q239 128 234 131 L228 155 Q239 145 238 136 T251 122 M272 125 Q257 131 259 143 T250 153 Q264 152 264 140 T272 125 M321 123 Q305 132 303 154 L313 133Z",
    shadow(0.16),
  );
  path(
    "M281 121 Q300 123 320 120 Q312 126 310 131 L304 164 Q284 161 267 166 Q267 130 281 121Z",
    down(120, 46, tone(0.51), tone(0.32), tone(0.24), tone(0.13)),
  );
  for (let x = 271; x < 305; x += 4)
    path("M" + x + " 163 q1 -32 10 -41", null, shadow(0.28), 1);
  glow(0, 234, 112, 60, 51, 0.28, 0.05);
  spot(179, 173, 94, 9, air, 0.14);
}
