// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { deviceTypeIcons } from "../src/device-type-icons";

// An appliance's icon as its layers: what stays still, then each moving
// part a glyph of its own with its motion, which styles.css plays only on
// a tile that is on.

const draw = (type: keyof typeof deviceTypeIcons) => {
  const Icon = deviceTypeIcons[type];
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(
    <Icon aria-hidden="true" className="size-[18px]" strokeDasharray="2 2" />,
  );
  return holder.firstElementChild!;
};

const motions = (type: keyof typeof deviceTypeIcons) =>
  [...draw(type).querySelectorAll("svg")]
    .slice(1)
    .map((layer) =>
      [...layer.classList]
        .filter((name) => name.startsWith("appliance-"))
        .join(" "),
    );

describe("an appliance's icon", () => {
  it.each([
    ["fan", ["appliance-spin"]],
    [
      "air-purifier",
      ["appliance-fall", "appliance-fall appliance-after-first"],
    ],
    [
      "coffee-machine",
      [
        "appliance-rise",
        "appliance-rise appliance-after-first",
        "appliance-rise appliance-after-second",
      ],
    ],
    ["heater", ["appliance-rise", "appliance-rise appliance-after-first"]],
    ["dehumidifier", ["appliance-fall"]],
    [
      "dishwasher",
      [
        "appliance-fall",
        "appliance-fall appliance-after-first",
        "appliance-fall appliance-after-second",
      ],
    ],
    ["dryer", ["appliance-rise", "appliance-rise appliance-after-first"]],
    ["washing-machine", ["appliance-spin"]],
    ["other-appliance", ["appliance-glow"]],
  ] as const)(
    "draws %s's moving parts over what stays still",
    (type, parts) => {
      expect(motions(type)).toEqual(parts);
    },
  );

  it("gives every layer the tile's size and stroke, as one icon", () => {
    const fan = draw("fan");
    expect(fan.tagName).toBe("SPAN");
    expect(fan.getAttribute("aria-hidden")).toBe("true");
    expect(fan.className).toContain("size-[18px]");
    const layers = [...fan.querySelectorAll("svg")];
    expect(layers).toHaveLength(2);
    for (const layer of layers) {
      expect(layer.getAttribute("stroke-dasharray")).toBe("2 2");
    }
  });

  it("turns the washing machine's water about its drum's middle", () => {
    const water = draw("washing-machine").querySelector(".appliance-spin")!;
    expect(water.getAttribute("style")).toContain(
      `transform-origin:50% ${(13 / 24) * 100}%`,
    );
  });

  it.each(["fridge", "freezer", "router", "other-stays-on", "plug"] as const)(
    "draws %s still, in one glyph",
    (type) => {
      expect(draw(type).tagName).toBe("svg");
    },
  );
});
