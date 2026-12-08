import { beforeAll, describe, expect, it } from "vitest";

import {
  animationOf,
  css,
  declarationsOf,
  initial,
  loadBuiltStyles,
  moving,
  normalise,
  rules,
  still,
} from "./built-styles";

// What the client's built stylesheet holds: the knot loader's turns, the
// bars, the frame and the effects each part keeps or drops.

beforeAll(loadBuiltStyles, 30_000);

it("gives the sign-in screen a fixed height on old and new web views", () => {
  const heights = (supports?: string) =>
    declarationsOf(".sheet-screen", supports).filter(
      ([property]) => property === "height",
    );
  expect(heights()).toEqual([["height", "100vh"]]);
  expect(heights("@supports(height:100dvh)")).toEqual([["height", "100dvh"]]);
});

it("lets the sign-in sheet scroll in the space below the bar", () => {
  expect(declarationsOf(".sheet-screen")).toContainEqual([
    "grid-template-rows",
    "auto minmax(0,1fr)",
  ]);
  expect(Object.fromEntries(declarationsOf(".sheet-scroll"))).toMatchObject({
    "overflow-y": "auto",
    "scrollbar-gutter": "stable both-edges",
  });
});

it("keeps Back's extended hit area out of the Mac window drag region", () => {
  const back = "[data-platform=macos] .sheet-bar button";
  expect([
    ...declarationsOf(`${back}:before`),
    ...declarationsOf(`${back}::before`),
  ]).toContainEqual(["-webkit-app-region", "no-drag"]);
});

it("gives the notification tab a hit area even when unavailable", () => {
  expect(declarationsOf(".notification-bar")).toContainEqual([
    "pointer-events",
    "none",
  ]);
  expect(declarationsOf(".notification-bar-tab")).toContainEqual([
    "pointer-events",
    "auto",
  ]);
  expect(
    declarationsOf(`${moving} .notification-bar-list[data-leaving]`),
  ).toEqual([["transform", "translateY(var(--bar-sink))"]]);
  expect(declarationsOf(`${moving} .notification-bar-list`)).toContainEqual([
    "transition",
    "transform .3s cubic-bezier(.32,.72,0,1)",
  ]);
});

it("caps the notification tab at 256 px and the available space, even with a list", () => {
  const widths = rules
    .filter(({ selectors }) =>
      selectors.some((selector) => selector.includes(".notification-bar-tab")),
    )
    .flatMap(({ declarations }) => declarations)
    .filter((declaration) => declaration.startsWith("max-width:"));
  expect(widths.map(normalise)).toEqual([
    `max-width:${normalise("min(256px, 100% - var(--bar-gutters) - var(--bar-sidebar-space))")}`,
  ]);
});

it("catches outside presses across the screen above the sidebar edge", () => {
  const catchLayer = Object.fromEntries(
    declarationsOf(".notification-bar-catch"),
  );
  expect(catchLayer).toMatchObject({
    position: "absolute",
    inset: "0",
    "-webkit-app-region": "no-drag",
  });
  const edge = Object.fromEntries(declarationsOf(".sidebar-edge"));
  const bar = Object.fromEntries(declarationsOf(".notification-bar"));
  expect(Number(catchLayer["z-index"])).toBeGreaterThan(
    Number(edge["z-index"]),
  );
  expect(Number(bar["z-index"])).toBeGreaterThanOrEqual(
    Number(catchLayer["z-index"]),
  );
});

it("fades the reduced edge veil in solid Carbon, or the page's colour", () => {
  const veil = "[data-effects=reduced] .edge-veil";
  expect(Object.fromEntries(declarationsOf(veil))).toMatchObject({
    "mask-image": "none",
    // Solid in its colour up to where it fades, with nothing mixed in.
    background:
      "linear-gradient(to top,var(--edge-veil-colour)calc(100% - var(--edge-veil-fade)),transparent 100%)",
  });
  expect(declarationsOf(".edge-veil")).toContainEqual([
    "--edge-veil-colour",
    "var(--carbon)",
  ]);
  expect(
    declarationsOf(
      "[data-effects=reduced] .home-screen[data-day-page] .edge-veil",
    ),
  ).toContainEqual(["--edge-veil-colour", "var(--background)"]);
});

it("bounds the notification list by the viewport and scrolls its rows", () => {
  // A row high for each item, and never taller than the window.
  const height = (unit: string) =>
    normalise(
      `min(var(--bar-list-height), 100${unit} - var(--bar-bottom) - var(--frame) - env(safe-area-inset-top))`,
    );
  expect(declarationsOf(".notification-bar-list")).toContainEqual([
    "height",
    height("vh"),
  ]);
  expect(
    declarationsOf(".notification-bar-list", "@supports(height:100dvh)"),
  ).toContainEqual(["height", height("dvh")]);
  expect(
    Object.fromEntries(declarationsOf(".notification-bar-rows")),
  ).toMatchObject({
    inset: "6px",
    display: "flex",
    "flex-direction": "column",
    "overflow-y": "auto",
  });
  // The veil is the bar's sibling, so both inherit their offset here.
  expect(declarationsOf(".home-screen")).toContainEqual([
    "--bar-bottom",
    normalise("calc(var(--frame) + 8px + env(safe-area-inset-bottom))"),
  ]);
});

it("lifts the notification tab above the lights switch and reserves space on narrow screens", () => {
  const narrow = (selector: string) =>
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .map(({ media, declarations }) => ({ media, declarations }));
  expect(narrow(".home-screen[data-lights-bar]")).toEqual([
    {
      media: "@medianotalland(width>=40rem)",
      declarations: [
        "--bar-bottom:calc(var(--frame) + 8px + 64px + 8px + env(safe-area-inset-bottom))",
      ],
    },
  ]);
  expect(narrow(".home-screen[data-lights-bar][data-bar] .page")).toEqual([
    {
      media: "@medianotalland(width>=40rem)",
      declarations: ["padding-bottom:calc(24px + env(safe-area-inset-bottom))"],
    },
  ]);
  expect(narrow(".home-screen[data-bar] .room-lights-bar")).toEqual([
    {
      media: "@medianotalland(width>=40rem)",
      declarations: ["padding-top:60px"],
    },
  ]);
});

it.each(["left", "right"])("stops the %s foot under Reduce motion", (foot) => {
  const selector = `.footsteps-walking .footsteps-${foot}`;
  expect(animationOf(moving, [selector])).toEqual({
    name: `footstep-${foot}`,
    duration: "31.2s",
    timingFunction: "linear",
    iterationCount: "infinite",
  });
  expect(animationOf(still, [selector])).toEqual(initial);
});

it.each([
  ["spin", "1.6s", "linear"],
  ["rise", "1.6s", "ease-out"],
  ["fall", "1.3s", "ease-in"],
  ["glow", "1.6s", "ease-in-out"],
])(
  "loops an appliance's %s on a tile that is on, and stops it under Reduce motion",
  (motion, duration, timingFunction) => {
    const selector = `[data-look=on] .appliance-${motion}`;
    expect(animationOf(moving, [selector])).toEqual({
      name: `appliance-${motion}`,
      duration,
      timingFunction,
      iterationCount: "infinite",
    });
    expect(animationOf(still, [selector])).toEqual(initial);
    // Off, it stands still wherever it is drawn.
    expect(animationOf(moving, [`.appliance-${motion}`])).toEqual(initial);
  },
);

function applianceFrames(motion: string) {
  const frames = new RegExp(
    `@keyframes appliance-${motion}\\{((?:[^{}]*\\{[^}]*\\})*)\\}`,
  ).exec(css)?.[1];
  expect(frames, motion).toBeDefined();
  return frames!;
}

it.each([
  ["spin", "transform", ["rotate(360deg)"]],
  ["rise", "transform", ["translateY(3px)", "translateY(-2px)"]],
  ["fall", "transform", ["translateY(-2px)", "translateY(3px)"]],
  ["glow", "opacity", [".35", "1"]],
])(
  "keeps the %s keyframes moving the appliance's part",
  (motion, property, values) => {
    const emitted = [
      ...applianceFrames(motion).matchAll(
        new RegExp(`${property}:([^;}]+)`, "g"),
      ),
    ].map(([, value]) => value);
    expect(emitted).toEqual(values);
  },
);

it("moves an appliance's parts by transform and opacity alone", () => {
  for (const motion of ["spin", "rise", "fall", "glow"]) {
    const frames = applianceFrames(motion);
    const properties = new Set(
      [...frames.matchAll(/([a-z-]+):/g)].map(([, property]) => property),
    );
    expect([...properties].sort(), motion).toEqual(
      [...properties]
        .filter((each) => each === "opacity" || each === "transform")
        .sort(),
    );
  }
});

// A part that follows another starts a moment ahead of it, so the two are
// never in step.
it("staggers the parts that follow another", () => {
  expect(
    declarationsOf(`${moving} [data-look=on] .appliance-after-first`),
  ).toEqual([["animation-delay", "-.3s"]]);
  expect(
    declarationsOf(`${moving} [data-look=on] .appliance-after-second`),
  ).toEqual([["animation-delay", "-.6s"]]);
});

// A pseudo-element inside :is() makes the whole rule invalid, which would
// leave every button in the bars a handle for the window.
it.each([".top-bar", ".overlay-header", ".sidebar-top"])(
  "keeps %s buttons and their extended hit areas out of the Mac window drag region",
  (bar) => {
    const controls = rules
      .filter(({ declarations }) =>
        declarations.includes("-webkit-app-region:no-drag"),
      )
      .flatMap(({ selectors }) => selectors)
      .flatMap((selector) => {
        const match = /^\[data-platform=macos\] (\S+) (\S+)$/.exec(selector);
        return match?.[1]?.split(/[(),]/).includes(bar) ? [match[2]] : [];
      });
    expect(controls).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^(?:button|:is\((?:\w+,)*button(?:,\w+)*\))$/),
        expect.stringMatching(/^button::?before$/),
        expect.stringMatching(/^button::?after$/),
      ]),
    );
  },
);

it("gives the sign-in and dashboard bars the same height on narrow screens", () => {
  for (const bar of [".sheet-bar", ".top-bar"]) {
    const heights = rules
      .filter(({ selectors }) => selectors.includes(bar))
      .flatMap(({ media, declarations }) =>
        declarations
          .filter((declaration) => declaration.startsWith("height:"))
          .map((declaration) => [media, declaration]),
      );
    expect(heights.at(-1)).toEqual([
      "@medianotalland(width>=40rem)",
      "height:calc(64px + env(safe-area-inset-top))",
    ]);
  }
});

describe("Playing's built CSS", () => {
  const forClass = (selector: string) =>
    rules.filter(({ selectors }) => selectors.includes(selector));

  it("splits Playing 60/40 side by side", () => {
    expect(
      forClass(".grid-cols-\\[minmax\\(0\\,3fr\\)_minmax\\(0\\,2fr\\)\\]"),
    ).toContainEqual(
      expect.objectContaining({
        media: "",
        container: "",
        declarations: ["grid-template-columns:minmax(0,3fr) minmax(0,2fr)"],
      }),
    );
  });

  it("holds the side-by-side picture still, as tall as the page, while the page scrolls", () => {
    expect(forClass(".h-\\[calc\\(100cqh-5rem\\)\\]")).toContainEqual(
      expect.objectContaining({
        media: "",
        container: "",
        declarations: ["height:calc(100cqh - 5rem)"],
      }),
    );
  });

  it("holds the stacked controls at the foot of the page's room", () => {
    expect(forClass(".min-h-\\[calc\\(100cqh-5rem\\)\\]")).toContainEqual(
      expect.objectContaining({
        declarations: ["min-height:calc(100cqh - 5rem)"],
      }),
    );
  });

  it("sizes an inset picture and a picture in a row to the room left", () => {
    const declared = rules.flatMap(({ declarations }) => declarations);
    expect(declared).toContainEqual(
      expect.stringMatching(
        /^--artwork-room:calc\(100cqh - 5rem - var\(--controls/,
      ),
    );
    expect(declared).toContainEqual(
      expect.stringMatching(
        /^width:clamp\(72px, calc\(100cqh - 5rem - var\(--controls/,
      ),
    );
  });

  it("fades the picture behind the header by a mask, and not under Reduce effects", () => {
    expect(declarationsOf(".playing-picture")).toContainEqual([
      "mask-image",
      expect.stringMatching(/^linear-gradient/),
    ]);
    expect(
      declarationsOf("[data-effects=reduced] .playing-picture"),
    ).toContainEqual(["mask-image", "none"]);
  });

  it.each([
    [12, 16],
    [18, 24],
  ])(
    "switches a mounted transport button from size %i to %i at 480 px",
    (small, large) => {
      for (const dimension of ["width", "height"]) {
        expect(forClass(".size-" + small)).toContainEqual(
          expect.objectContaining({
            container: "",
            declarations: expect.arrayContaining([
              `${dimension}:calc(var(--spacing) * ${small})`,
            ]),
          }),
        );
        expect(forClass(".\\@min-\\[480px\\]\\:size-" + large)).toContainEqual(
          expect.objectContaining({
            container: "@container(width>=480px)",
            declarations: expect.arrayContaining([
              `${dimension}:calc(var(--spacing) * ${large})`,
            ]),
          }),
        );
      }
    },
  );
});

describe("the knot loader's built CSS", () => {
  it.each(["upright", "lying"])(
    "draws and pulls out the %s path every 4.8 s, over and over",
    (loop) => {
      expect(
        animationOf(moving, [
          ".knot-loader path",
          `.knot-loader .knot-${loop}`,
        ]),
      ).toMatchObject({
        name: "knot-line",
        duration: "4.8s",
        iterationCount: "infinite",
      });
    },
  );

  it("rests only on the whole knot, and keeps its speed where it vanishes", () => {
    const keyframes = /@keyframes knot-line\{.*?\}\}/.exec(css)?.[0];
    // Mirror images: stopping at the knot, and as fast at the end of pulling
    // out as at the start of drawing, so that nothing waits in between.
    expect(keyframes).toContain("cubic-bezier(.33,.67,.67,1)");
    expect(keyframes).toContain("cubic-bezier(.33,0,.67,.33)");
  });

  it("keeps both paths' dashes, so one offset drives the whole line", () => {
    expect(css).toContain("stroke-dasharray:60.3 130");
    // The trailing 0 closes a pattern that wraps round to -28.2.
    expect(css).toContain("stroke-dasharray:32.1 61 28.2 0");
  });

  it("turns the drawing a quarter with each turn of the line", () => {
    expect(animationOf(moving, [".knot-loader g"])).toEqual({
      name: "knot-turns",
      duration: "19.2s",
      timingFunction: "step-end",
      iterationCount: "infinite",
    });
    expect(css).toContain("@keyframes knot-turns{");
    // Round any other point, the knot would swing out of its square.
    expect(css).toMatch(/\.knot-loader g\{[^}]*transform-origin:(center|50%)/);
  });

  it("breathes where motion is reduced", () => {
    expect(animationOf(still, [".knot-loader"])).toEqual({
      name: "knot-breathe",
      duration: "2.4s",
      timingFunction: "ease-in-out",
      iterationCount: "infinite",
    });
    expect(animationOf(still, [".knot-loader g"]).name).toBe("none");
    for (const loop of ["upright", "lying"]) {
      expect(
        animationOf(still, [".knot-loader path", `.knot-loader .knot-${loop}`])
          .name,
      ).toBe("none");
    }
    expect(css).toContain("@keyframes knot-breathe{");
  });
});

it("builds both motion variants against data-motion", () => {
  const reduced = ":where([data-motion=reduced],[data-motion=reduced] *)";
  const regular =
    ":where(:root:not([data-motion=reduced]),:root:not([data-motion=reduced]) *)";
  const transition = ".motion-reduce\\:transition-none";
  const entrance = ".motion-safe\\:animate-in";
  expect(css).toContain(`${transition}${reduced}`);
  expect(css).toContain(`${entrance}${regular}`);
  const systemMotionSelectors = rules
    .filter(({ media }) => media.includes("prefers-reduced-motion"))
    .flatMap(({ selectors }) => selectors);
  expect(
    systemMotionSelectors.some(
      (selector) =>
        selector.startsWith(transition) || selector.startsWith(entrance),
    ),
  ).toBe(false);
});

describe("the top bar's fade in the built CSS", () => {
  it("comes in as the page scrolls, with the screen's background", () => {
    const fade = declarationsOf(".top-fade");
    const properties = fade.map(([property]) => property);
    const at = (property: string) => properties.lastIndexOf(property);
    expect(Object.fromEntries(fade)).toMatchObject({
      background: "inherit",
      inset: "0",
      "mask-size": "100% 40px",
      "mask-position": normalise("0 var(--page-top)"),
      "mask-repeat": "no-repeat",
      opacity: "0",
      "animation-name": "top-fade-in",
      "animation-timeline": "--page",
      "animation-range": "0 24px",
    });
    // A shorthand after a longhand would undo it.
    expect(properties).not.toContain("background-attachment");
    expect(at("animation")).toBeLessThan(at("animation-timeline"));
    expect(css).toContain("@keyframes top-fade-in{to{opacity:1}}");
  });

  it("is a plain band of the page's colour over an app's flat page", () => {
    expect(
      Object.fromEntries(declarationsOf(".panel[data-flat] .top-fade")),
    ).toMatchObject({
      height: "40px",
      "mask-image": "none",
    });
    expect(
      declarationsOf(
        ".panel[data-flat] .top-fade",
        "@supportsnot((animation-timeline:scroll())and(timeline-scope:--page))",
      ),
    ).toEqual([["height", "24px"]]);
  });

  it("follows the page's scroll from beside it", () => {
    expect(declarationsOf(".page")).toContainEqual([
      "scroll-timeline",
      "--page block",
    ]);
    expect(declarationsOf(".panel")).toContainEqual([
      "timeline-scope",
      "--page",
    ]);
  });

  it("stays as a 24 px band where the scroll cannot drive it", () => {
    expect(
      declarationsOf(
        ".top-fade",
        "@supportsnot((animation-timeline:scroll())and(timeline-scope:--page))",
      ),
    ).toEqual(
      expect.arrayContaining([
        ["opacity", "1"],
        ["mask-size", "100% 24px"],
      ]),
    );
  });
});

// A colour with alpha written as hex, `#0000` or `#ffffff24`, which the
// Shelly Wall Display's web view drops along with its declaration. Only
// declarations' values are read, so a selector such as `.bg-\[\#0000\]`
// isn't taken for a colour.
const hexAlpha = /#(?:[\da-f]{4}|[\da-f]{8})(?![\w-])/i;

describe("colours in the built CSS", () => {
  it("are written as rgba() or transparent where they have alpha, never as hex", () => {
    const values = rules.flatMap((rule) =>
      rule.declarations.map((declaration) =>
        declaration.slice(declaration.indexOf(":") + 1),
      ),
    );
    expect(values.filter((value) => hexAlpha.test(value))).toEqual([]);
    expect(declarationsOf(".border-transparent")).toEqual([
      ["border-color", "transparent"],
    ]);
    expect(declarationsOf(":root")).toContainEqual([
      "--hairline-on-carbon",
      "rgba(255,255,255,.14)",
    ]);
  });
});

describe("the frame's backing under the glass in the built CSS", () => {
  const backing = (covered: string) =>
    declarationsOf(
      `[data-platform=macos] .home-screen[${covered}] .frame-under-glass`,
    );

  it("comes in under an overlay, on macOS only, as it opens", () => {
    expect(backing("data-covered")).toEqual([["opacity", "1"]]);
  });

  it("keeps the screen's own pointer events and catches presses below the overlay", () => {
    const screen = ".home-screen[data-holds-pointer]";
    expect(declarationsOf(screen)).toContainEqual(["pointer-events", "auto"]);
    const barrier = [
      ...declarationsOf(`${screen}:after`),
      ...declarationsOf(`${screen}::after`),
    ];
    expect(barrier).toEqual(
      expect.arrayContaining([
        ["content", '""'],
        ["position", "absolute"],
        ["inset", "0"],
        ["z-index", "9"],
        ["pointer-events", "auto"],
      ]),
    );
  });

  it("keeps following the glass's fade where motion is reduced", () => {
    const backingSelectors = [".frame", ".frame-under-glass"].map(
      (selector) => `${still} ${selector}`,
    );

    expect(
      rules
        .filter((rule) =>
          rule.selectors.some((selector) =>
            backingSelectors.includes(selector),
          ),
        )
        .flatMap((rule) => rule.declarations),
    ).not.toContain("transition:none");
    expect(declarationsOf(".frame-under-glass")).toContainEqual([
      "transition",
      "opacity .2s",
    ]);
  });

  it("comes in under a veil, on macOS only, on the veil's own delay", () => {
    const veil = declarationsOf(".veil").find(([property]) =>
      property!.startsWith("animation"),
    )![1]!;
    const transition = backing("data-veiled").find(
      ([property]) => property === "transition",
    )![1]!;
    const seconds = (value: string) => value.match(/[\d.]*\d+m?s/g);

    expect(backing("data-veiled")).toContainEqual(["opacity", "1"]);
    expect(seconds(transition)).toEqual(seconds(veil));
  });

  it("waits for the veil even when the screen first mounts under it", () => {
    expect(
      declarationsOf(
        "[data-platform=macos] .home-screen[data-veiled] .frame-under-glass",
        "",
        true,
      ),
    ).toEqual([["opacity", "0"]]);
  });
});

// Reduce effects (src/effects.ts): the frosted glass's one blur, gone where
// <html> says data-effects="reduced", where floating glass is denser.
describe("Reduce effects in the built CSS", () => {
  const reduced = ":where([data-effects=reduced],[data-effects=reduced] *)";

  it("blurs frosted glass, and doesn't under Reduce effects or on an app's page", () => {
    // 24 px unless a part asks for less, as the notification bar's veil.
    const blur = "blur(var(--frosted-blur,24px))var(--frosted-extra-filter,)";
    expect(declarationsOf(".frosted")).toEqual([
      ["-webkit-backdrop-filter", blur],
      ["backdrop-filter", blur],
    ]);
    expect(css).toContain(
      `.frosted${reduced}{-webkit-backdrop-filter:none;backdrop-filter:none}`,
    );
    expect(declarationsOf(".app-page .frosted")).toEqual([
      ["-webkit-backdrop-filter", "none"],
      ["backdrop-filter", "none"],
    ]);
  });

  it("keeps live backdrop filters in the frosted utility", () => {
    const liveFilters = rules
      .filter(({ declarations }) =>
        declarations.some(
          (declaration) =>
            /^(?:-webkit-)?backdrop-filter:(?!none$|var\(--tw-backdrop-)/.test(
              declaration,
            ) || /^--tw-backdrop-[\w-]+:(?!\s*initial$)\s*\S/.test(declaration),
        ),
      )
      .flatMap(({ selectors }) => selectors);

    // Tailwind emits its default blur utility from the frame's class selector.
    expect(
      liveFilters.filter((selector) => selector !== ".backdrop-blur"),
    ).toEqual([".frosted", ".data-glass\\:frosted[data-glass]"]);
  });

  it("makes the veil solid Carbon, over a page in Day too", () => {
    expect(css).toContain(
      `.reduce-effects\\:bg-\\(--carbon\\)${reduced}{background-color:var(--carbon)}`,
    );
    expect(css).toContain(
      ":root:not([data-effects=reduced]) .home-screen[data-day-page]>.veil-glass{",
    );
    expect(css).not.toMatch(
      /(^|[},])\.home-screen\[data-day-page\]>\.veil-glass\{/,
    );
  });

  it("brings an overlay and the frame's backing in and out at once", () => {
    // After the fade's own rules, which it outweighs only by coming later.
    for (const phase of ["open", "closed"]) {
      const still = css.indexOf(
        `.reduce-effects\\:data-${phase}\\:animate-none${reduced}:where([data-state=${phase}])`,
      );
      const fade = css.indexOf(
        `.data-${phase}\\:animate-${phase === "open" ? "in" : "out"}:where(`,
      );
      expect(fade).toBeGreaterThan(-1);
      expect(still).toBeGreaterThan(fade);
    }
    expect(css).toMatch(
      /\.reduce-effects\\:data-closed\\:animate-none[^{]*\{animation:none\}/,
    );
    expect(declarationsOf("[data-effects=reduced] .frame-under-glass")).toEqual(
      [["transition", "none"]],
    );
  });

  it("keeps the screen behind an overlay drawn, so closing shows it at once", () => {
    const coveredScreen =
      /\.home-screen(?:\[[^\]]*\])*\[data-covered(?:="")?\]/;
    const shellPart =
      /\.(?:home-screen|frame(?:-top|-neutral|-place|-under-glass)?|sidebar-column|panel)(?![\w-])/;
    const hiddenShell = rules
      .filter(({ declarations }) =>
        declarations.some((declaration) =>
          /^visibility:\s*hidden(?:\s*!important)?$/i.test(declaration),
        ),
      )
      .flatMap(({ selectors }) => selectors)
      .filter((selector) => {
        // Only the last compound targets the element itself. Keep :is() together.
        const target = selector.split(/[\s>+~]+(?![^()]*\))/).at(-1) ?? "";
        return coveredScreen.test(selector) && shellPart.test(target);
      });

    expect(hiddenShell).toEqual([]);
  });

  it("cuts the top fade hard, down to the page's top edge", () => {
    // The minifier orders a rule's declarations its own way.
    const sorted = (selector: string) => declarationsOf(selector).sort();
    expect(sorted("[data-effects=reduced] .top-fade")).toEqual([
      ["-webkit-mask-image", "none"],
      ["clip-path", "inset(0 0 calc(100% - var(--page-top))0)"],
      ["mask-image", "none"],
    ]);
    expect(
      sorted("[data-effects=reduced] .panel[data-flat] .top-fade"),
    ).toEqual([
      ["background", "var(--background)"],
      ["clip-path", "none"],
      ["height", "var(--page-top)"],
      ["inset", "0 0 auto"],
    ]);
  });

  it("makes the floating sidebar solid, in a place's deepened background", () => {
    expect(declarationsOf("[data-effects=reduced] .sidebar-float")).toEqual([
      ["background", "var(--float-solid,var(--card))"],
      ["box-shadow", "inset 0 0 0 1px var(--hairline)"],
    ]);
    // A place's glass over it, else the mode's card as glass.
    const sidebar = new Map(declarationsOf(".sidebar-float"));
    expect(sidebar.get("background")).toMatch(/^var\(--float-glass,/);
    expect(sidebar.get("--frosted-extra-filter")).toBe("saturate(1.4)");
    expect(sidebar.has("backdrop-filter")).toBe(false);
    expect(sidebar.has("-webkit-backdrop-filter")).toBe(false);
  });
});
