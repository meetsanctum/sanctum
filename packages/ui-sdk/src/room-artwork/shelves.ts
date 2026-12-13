import type { Brushes } from "./brushes";

export function shelves(brush: Brushes, pantry: boolean) {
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
    move,
    glow,
    plant,
    circle,
    rod,
    globe,
    sconce,
    wall,
  } = brush;

  wall(147);
  glow(1, 252, 42, 123, 107, 0.7);
  glow(2, 161, 91, 107, 82, 0.68);
  const box = (x: number, y: number, w: number, h: number, l = 0.75) =>
    move(x, y, 1, () => {
      rect(2, -h + 2, w, h, shadow(0.25), 1);
      rect(
        0,
        -h,
        w,
        h,
        across(0, w, tone(l * 0.78), tone(l), tone(l * 0.84)),
        1.6,
      );
      rect(0, -h + 2, w, 3, shadow(0.19));
      rect(-1, -h - 1, w + 2, 3, tone(l + 0.16), 0.7);
      if (l < 0.65) {
        rect(w * 0.42, -h, w * 0.16, h, tone(l * 0.76));
        rect(w * 0.1, -h * 0.71, w * 0.26, h * 0.27, tone(1.35), 0.4);
        rect(w * 0.13, -h * 0.6, w * 0.18, 0.7, tone(0.28));
      } else {
        rect(w * 0.31, -h * 0.71, w * 0.38, h * 0.29, tone(l * 0.48), 1);
        rect(w * 0.33, -h * 0.68, w * 0.34, h * 0.235, tone(1.41), 0.7);
        rect(w * 0.41, -h * 0.6, w * 0.18, 1, tone(0.36));
      }
    });
  const basket = (x: number, y: number, w: number, h: number) =>
    move(x, y, 1, () => {
      rect(
        0,
        -h,
        w,
        h,
        across(0, w, shade(0, 0.48), shade(0, 0.9), shade(0, 0.54)),
        3,
      );
      for (let j = 3; j < w; j += 3.2) rect(j, -h, 1, h, shadow(0.24));
      for (let j = 1; j < h; j += 3.2) rect(0, -j, w, 1.1, shadow(0.22));
      rect(-1, -h - 1, w + 2, 3, shade(0, 0.88), 1);
      rect(w * 0.34, -h * 0.75, w * 0.32, 4, tone(0.14), 2);
    });
  const jar = (x: number, y: number, s: number, f: number) =>
    move(x, y, s, () => {
      rect(
        -8,
        -27,
        16,
        27,
        across(-8, 16, linen(0.43), linen(0.12), shadow(0.1), linen(0.46)),
        3,
      );
      rect(
        -7,
        -21,
        14,
        20,
        across(-7, 14, tone(f * 0.85), tone(f * 1.04), tone(f * 0.63)),
        2,
      );
      rect(-7.6, -29, 15.2, 4, tone(0.23), 1);
      rect(-5.8, -25, 1.4, 21, linen(0.37), 1);
      rect(-4.5, -17, 9, 8, tone(1.28), 1);
      rect(-3, -14, 6, 1, tone(0.27));
    });
  const bottle = (x: number, y: number, s: number) =>
    move(x, y, s, () => {
      path(
        "M-6 0 V-19 Q-6 -23 -2 -25 V-35 H2 V-25 Q6 -23 6 -19 V0Z",
        across(-6, 12, tone(0.12), tone(0.36), tone(0.08)),
      );
      rect(-5, -16, 10, 11, tone(1.05), 1);
      rect(-2.5, -36, 5, 4, tone(0.48), 0.8);
    });
  const bay = (x: number, w: number, levels: number[]) => {
    rect(x, 0, w, 146, across(x, w, tone(0.22), shade(1, 0.46), tone(0.15)));
    for (let j = 0; j < levels.length; j++) {
      const top = j ? levels[j - 1]! + 4 : 0,
        y = levels[j]!;
      rect(
        x + 3,
        top,
        w - 6,
        y - top,
        down(top, y - top, shade(1, 0.88), tone(0.56), tone(0.22)),
      );
      rect(x, y, w, 5, down(y, 5, tone(0.81), tone(0.39), tone(0.18)));
      if (j) {
        rect(x + 3, top, w - 6, 1.2, shine(0, 0.72));
        glow(0, x + w / 2, top + 2, w * 0.67, 27, 0.72);
      }
    }
    for (const xp of [x, x + w - 4]) rod(xp, 0, 150, 4);
  };
  if (pantry) {
    bay(137, 115, [36, 75, 115, 143]);
    bay(250, 105, [36, 75, 115, 143]);
    for (const [x, y] of [
      [148, 36],
      [151, 75],
      [267, 75],
      [261, 36],
    ] as const) {
      for (let j = 0; j < 5; j++)
        jar(
          x + j * 18,
          y,
          0.73 + ((x + j * 3) % 5) * 0.074,
          0.39 + ((x + j) % 4) * 0.23,
        );
    }
    for (let j = 0; j < 4; j++) bottle(153 + j * 14, 115, 0.8 + (j % 3) * 0.08);
    for (let j = 0; j < 4; j++)
      rect(210, 111 - j * 4, 30, 4, tone(1.21 - 0.12 * j), 2);
    basket(257, 115, 48, 21);
    for (let j = 0; j < 5; j++)
      ellipse(
        264 + j * 8,
        93 - (j % 2) * 4,
        4,
        9,
        shade(0, 0.91 + 0.17 * (j % 2)),
        (j - 2) * 0.3,
      );
    jar(320, 115, 0.84, 0.54);
    jar(338, 115, 0.93, 0.8);
    for (let x of [143, 196, 256, 305]) basket(x, 143, x < 250 ? 47 : 43, 20);
    globe(111, 48, 14);
    glow(0, 138, 63, 62, 77, 0.62);
    ellipse(216, 161, 87, 12, shadow(0.42));
    rect(
      115,
      141,
      113,
      35,
      across(115, 113, tone(0.47), tone(0.32), tone(0.16)),
    );
    rect(108, 138, 128, 5, tone(0.81), 2);
    ellipse(186, 134, 23, 5, tone(0.34));
    for (let j = 0; j < 5; j++)
      circle(
        170 + j * 8,
        131 - (j % 2) * 3,
        5.5,
        shade(0, 0.92 + 0.19 * (j % 3)),
      );
    path("M162 131 Q166 143 186 140 Q204 143 210 131Z", tone(0.92));
    plant(137, 138, 0.68);
  } else {
    bay(115, 101, [43, 92, 141]);
    bay(214, 106, [43, 92, 141]);
    box(122, 43, 39, 26, 0.46);
    box(164, 43, 44, 31, 0.83);
    box(222, 43, 54, 26, 0.82);
    box(278, 43, 34, 30, 0.53);
    box(125, 92, 60, 37, 0.8);
    box(224, 92, 42, 30, 0.45);
    box(270, 92, 42, 16, 0.93);
    box(270, 75, 42, 15, 0.87);
    for (let j = 0; j < 3; j++)
      rect(188 + j * 7, 57 + j * 2, 6, 35 - j * 2, tone(0.44 + j * 0.22), 0.6);
    box(121, 141, 37, 27, 0.91);
    box(162, 141, 46, 32, 0.52);
    box(223, 141, 87, 35, 0.74);
    rect(215, 0, 4, 148, tone(0.09));
    for (const x of [116, 214, 317])
      for (let j = 2; j < 140; j += 8) rect(x, j, 1.4, 2.5, shadow(0.66));
    sconce(342, 37);
    for (let j = 0; j < 3; j++) {
      const x = 321 + j * 10;
      rect(
        x,
        76 + j * 9,
        10,
        78 - j * 9,
        across(x, 10, tone(0.43), tone(1.02), tone(0.34)),
      );
      ellipse(x + 5, 76 + j * 9, 5, 1.6, tone(0.21));
    }
    move(
      215,
      151,
      1,
      () => {
        for (let j = 0; j < 6; j++)
          rect(
            1,
            -14 - j * 17,
            32,
            4,
            down(-14 - j * 17, 4, tone(1.23), tone(0.52)),
            1,
          );
        for (let x of [-2, 31]) rod(x, -108, 110, 5);
      },
      0.17,
    );
    box(135, 158, 51, 35, 0.51);
    box(149, 123, 36, 19, 0.71);
    glow(0, 241, 12, 113, 81, 0.53, 0.31);
  }
}
