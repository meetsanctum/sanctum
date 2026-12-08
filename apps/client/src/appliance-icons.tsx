import { cn } from "cn";
import {
  createLucideIcon,
  type IconNode,
  type LucideProps,
} from "lucide-react";
import type { ComponentType } from "react";

// The icons of appliances that move while they are on: a fan's blades
// turn, heat rises from a heater, steam from a coffee machine, air flows
// from a purifier, a drop falls in a dehumidifier, a washing machine's drum
// turns, warmth rises in a dryer's, water sprays in a dishwasher, and the
// bolt of an Other pulses. Each moving part is a glyph of its own on the
// same grid, laid over what stays still, so only its transform and opacity
// change and a weak display composites it (styles.css). It moves only on
// a tile that is on, and stands still under Reduce motion. What stays on
// never moves: being on says nothing of it.

/** An icon drawn with Lucide's props, a moving one included. */
export type TypeIcon = ComponentType<LucideProps>;

type Part = {
  node: IconNode;
  motion: "spin" | "rise" | "fall" | "glow";
  // A part that follows another of the same motion, a moment after it.
  after?: "first" | "second";
  // Where it turns, as a point of its 24-unit grid, where that isn't the
  // middle.
  origin?: string;
};

function moving(name: string, still: IconNode, parts: Part[]): TypeIcon {
  const Still = createLucideIcon(name, still);
  const layers = parts.map((part, index) => ({
    ...part,
    Icon: createLucideIcon(`${name}-${index + 1}`, part.node),
  }));
  function MovingIcon({ className, style, ref: _ref, ...props }: LucideProps) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid shrink-0 *:col-start-1 *:row-start-1 *:size-full",
          className,
        )}
        style={style}
      >
        <Still {...props} />
        {layers.map(({ Icon, motion, after, origin }, index) => (
          <Icon
            key={index}
            {...props}
            className={cn(
              `appliance-${motion}`,
              after && `appliance-after-${after}`,
            )}
            style={origin ? { transformOrigin: origin } : undefined}
          />
        ))}
      </span>
    );
  }
  MovingIcon.displayName = name;
  return MovingIcon;
}

// Lucide's fan: the blades turn about the hub.
export const MovingFan = moving(
  "fan",
  [["path", { d: "M12 12v.01", key: "hub" }]],
  [
    {
      node: [
        [
          "path",
          {
            d: "M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z",
            key: "blades",
          },
        ],
      ],
      motion: "spin",
    },
  ],
);

// Lucide's air-vent: the air flows down out of it.
export const MovingAirPurifier = moving(
  "air-vent",
  [
    [
      "path",
      {
        d: "M6 12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2",
        key: "vent",
      },
    ],
    ["path", { d: "M6 8h12", key: "slat" }],
  ],
  [
    {
      node: [["path", { d: "M18 17.5a2.5 2.5 0 1 1-4 2.03V12", key: "air" }]],
      motion: "fall",
    },
    {
      node: [["path", { d: "M6.6 15.572A2 2 0 1 0 10 17v-5", key: "air" }]],
      motion: "fall",
      after: "first",
    },
  ],
);

// Lucide's coffee: steam rises from the cup.
export const MovingCoffeeMachine = moving(
  "coffee",
  [
    [
      "path",
      {
        d: "M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1",
        key: "cup",
      },
    ],
  ],
  [
    { node: [["path", { d: "M6 2v2", key: "steam" }]], motion: "rise" },
    {
      node: [["path", { d: "M10 2v2", key: "steam" }]],
      motion: "rise",
      after: "first",
    },
    {
      node: [["path", { d: "M14 2v2", key: "steam" }]],
      motion: "rise",
      after: "second",
    },
  ],
);

// A box with a drop in it and its tank's line below: the drop falls.
export const MovingDehumidifier = moving(
  "dehumidifier",
  [
    [
      "rect",
      { x: "4", y: "2", width: "16", height: "20", rx: "2", key: "box" },
    ],
    ["path", { d: "M8 18h8", key: "tank" }],
  ],
  [
    {
      node: [
        [
          "path",
          {
            d: "M12 7c-1.5 2-2.5 3.3-2.5 4.5a2.5 2.5 0 0 0 5 0C14.5 10.3 13.5 9 12 7Z",
            key: "drop",
          },
        ],
      ],
      motion: "fall",
    },
  ],
);

// Lucide's heater: heat rises from it.
export const MovingHeater = moving(
  "heater",
  [
    ["path", { d: "M6 10h.01", key: "dial-1" }],
    ["path", { d: "M6 14h.01", key: "dial-2" }],
    ["path", { d: "M10 16v-4", key: "fin-1" }],
    ["path", { d: "M14 16v-4", key: "fin-2" }],
    ["path", { d: "M18 16v-4", key: "fin-3" }],
    [
      "path",
      {
        d: "M20 6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3",
        key: "body",
      },
    ],
    ["path", { d: "M5 20v2", key: "foot-1" }],
    ["path", { d: "M19 20v2", key: "foot-2" }],
  ],
  [
    {
      node: [["path", { d: "M11 8c2-3-2-3 0-6", key: "heat" }]],
      motion: "rise",
    },
    {
      node: [["path", { d: "M15.5 8c2-3-2-3 0-6", key: "heat" }]],
      motion: "rise",
      after: "first",
    },
  ],
);

// A box with its door's edge, water spraying and a rack of plates.
export const MovingDishwasher = moving(
  "dishwasher",
  [
    [
      "rect",
      { x: "3", y: "2", width: "18", height: "20", rx: "2", key: "box" },
    ],
    ["path", { d: "M3 7h18", key: "panel" }],
    ["path", { d: "M7 13v5", key: "plate-1" }],
    ["path", { d: "M10.5 13v5", key: "plate-2" }],
    ["path", { d: "M14 13v5", key: "plate-3" }],
    ["path", { d: "M17 13v5", key: "plate-4" }],
  ],
  [
    { node: [["path", { d: "M8.5 9.5v.5", key: "spray" }]], motion: "fall" },
    {
      node: [["path", { d: "M12 9.5v.5", key: "spray" }]],
      motion: "fall",
      after: "first",
    },
    {
      node: [["path", { d: "M15.5 9.5v.5", key: "spray" }]],
      motion: "fall",
      after: "second",
    },
  ],
);

// A washing machine's box and drum, with warmth rising in the drum.
export const MovingDryer = moving(
  "dryer",
  [
    [
      "rect",
      { x: "3", y: "2", width: "18", height: "20", rx: "2", key: "box" },
    ],
    ["path", { d: "M3 6h3", key: "panel" }],
    ["circle", { cx: "12", cy: "13", r: "5", key: "drum" }],
  ],
  [
    {
      node: [
        ["path", { d: "M10.5 11c.7.7.7 1.3 0 2s-.7 1.3 0 2", key: "heat" }],
      ],
      motion: "rise",
    },
    {
      node: [
        ["path", { d: "M13.5 11c.7.7.7 1.3 0 2s-.7 1.3 0 2", key: "heat" }],
      ],
      motion: "rise",
      after: "first",
    },
  ],
);

// Lucide's washing-machine: the water in its drum turns about the drum's
// middle.
export const MovingWashingMachine = moving(
  "washing-machine",
  [
    ["path", { d: "M3 6h3", key: "panel" }],
    ["path", { d: "M17 6h.01", key: "light" }],
    [
      "rect",
      { width: "18", height: "20", x: "3", y: "2", rx: "2", key: "box" },
    ],
    ["circle", { cx: "12", cy: "13", r: "5", key: "drum" }],
  ],
  [
    {
      node: [
        [
          "path",
          { d: "M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5", key: "water" },
        ],
      ],
      motion: "spin",
      origin: `50% ${(13 / 24) * 100}%`,
    },
  ],
);

// Lucide's plug-zap: the bolt pulses.
export const MovingOtherAppliance = moving(
  "plug-zap",
  [
    [
      "path",
      {
        d: "M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z",
        key: "plug",
      },
    ],
    ["path", { d: "m2 22 3-3", key: "cord" }],
    ["path", { d: "M7.5 13.5 10 11", key: "prong-1" }],
    ["path", { d: "M10.5 16.5 13 14", key: "prong-2" }],
  ],
  [
    {
      node: [["path", { d: "m18 3-4 4h6l-4 4", key: "bolt" }]],
      motion: "glow",
    },
  ],
);
