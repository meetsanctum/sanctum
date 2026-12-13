import type { Brushes } from "./brushes";

export function garage(brush: Brushes) {
  const {
    light,
    tone,
    shade,
    shine,
    shadow,
    linen,
    rect,
    path,
    down,
    across,
    spot,
    move,
    glow,
    wall,
    black,
    g,
  } = brush;
  wall(132);
  rect(147, 12, 184, 117, tone(0.12));
  rect(151, 16, 176, 112, shade(1, 0.74));
  for (let j = 0; j < 7; j++) {
    rect(151, 17 + j * 16, 176, 1.6, tone(0.17));
    rect(151, 19 + j * 16, 176, 0.7, linen(0.18));
  }
  for (let x = 160; x < 316; x += 41) {
    rect(x, 24, 36, 16, tone(0.12), 1);
    rect(x + 2, 26, 32, 12, down(26, 12, shade(2, 0.86), shine(2, 0.83)));
  }
  for (let x of [132, 344]) {
    rect(x - 2, 14, 4, 105, shine(2, 0.72));
    glow(2, x, 69, 41, 102, 0.81);
  }
  rect(182, 9, 113, 3, shine(1, 1));
  glow(1, 238, 13, 124, 68, 0.96);
  spot(240, 148, 104, 16, black, 0.96);
  for (let x of [167, 286]) rect(x, 112, 25, 38, tone(0.05), 6);
  for (let x of [156, 299]) rect(x, 86, 24, 9, tone(0.18), 4);
  path(
    "M161 136 L161 114 Q162 100 175 92 L191 63 Q194 57 206 56 Q239 52 272 56 Q284 57 288 63 L304 92 Q317 100 317 114 L317 136 Q315 141 309 141 H169 Q161 141 161 136Z",
    down(
      54,
      88,
      tone(1.1),
      tone(0.42),
      tone(0.94),
      tone(0.53),
      tone(0.12),
      tone(0.24),
    ),
  );
  path(
    "M181 91 L196 63 Q239 57 282 63 L297 91 Q240 86 181 91Z",
    across(182, 115, tone(0.32), tone(0.09), tone(0.23)),
  );
  path(
    "M187 89 L202 63 L219 62 L199 89Z M206 89 L227 61 H233 L213 89Z",
    linen(0.15),
  );
  path(
    "M197 92 L210 103 H270 L282 92 M164 112 Q236 121 314 112",
    null,
    shadow(0.42),
    1,
  );
  path("M192 123 Q238 126 287 123 L280 136 H200Z", tone(0.055));
  for (let x of [181, 297]) {
    move(x, 108, 1, () => {
      g.scale(x === 181 ? 1 : -1, 1);
      path("M-14 -4 L21 0 L16 7 L-11 5Z", tone(0.09));
      path("M-12 -2 L17 1 L13 4 L-10 2Z", shine(0, 1.25));
    });
    glow(0, x, 109, 47, 19, 0.83, 0.45);
    spot(x, 159, 49, 13, light(0), 0.48);
  }
  rect(224, 126, 30, 7, tone(0.89), 1);
}
