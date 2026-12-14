// @vitest-environment jsdom
import { Sun } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { SectionTile } from "../src/kit";

// A section's tile, such as a mood's, glows in the colours the room's lights
// take when it is pressed; one without colours is plain glass. Either is
// White while active.

const render = (element: React.ReactElement) => {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(element);
  return container.querySelector("button")!;
};
const tile = { icon: Sun, name: "Evening", onClick: () => undefined };

it("is plain glass without colours", () => {
  const button = render(<SectionTile {...tile} />);
  expect(button.hasAttribute("data-glow")).toBe(false);
  expect(button.getAttribute("style")).toBeNull();
});

it("glows in its colours, and is White while active", () => {
  const colours = [{ hue: 30, saturation: 90 }, { colorTemperature: 370 }];
  const off = render(<SectionTile {...tile} colours={colours} />);
  expect(off.hasAttribute("data-glow")).toBe(true);
  expect(off.getAttribute("data-look")).toBe("off");
  expect(off.style.getPropertyValue("--glow")).toMatch(
    /^radial-gradient\(90% 140% at 0% 0%, rgb\(255 140 25 \/ 30%\)/,
  );

  const on = render(<SectionTile {...tile} colours={colours} active />);
  expect(on.getAttribute("data-look")).toBe("on");
  expect(on.getAttribute("aria-pressed")).toBe("true");
  // The glow is drawn only while it is off, so White shows.
  expect(on.className).toContain("data-glow:data-[look=off]:");
});

it("draws a round behind its icon only where pressing it acts at once", () => {
  const acts = render(<SectionTile {...tile} active={false} />);
  expect(acts.querySelector("[data-round]")).not.toBeNull();
  const active = render(<SectionTile {...tile} active />);
  expect(active.querySelector("[data-round]")).not.toBeNull();
  // One that opens something, such as a mood to edit, says nothing of
  // being active, and shows its icon alone.
  const opens = render(<SectionTile {...tile} />);
  expect(opens.querySelector("[data-round]")).toBeNull();
  for (const button of [acts, active, opens]) {
    const icon = button.querySelector("svg")!.parentElement!;
    expect([...icon.classList].filter((name) => name.includes("bg-"))).toEqual([
      "data-round:bg-(--tile-chip)",
      "group-data-[look=on]:data-round:bg-(--tile-on-ink)/8",
    ]);
  }
});

it("glows in a mood's colours while idle, with no room drawn, and is White while active", () => {
  const colours = [{ hue: 30, saturation: 80 }];
  const idle = render(
    <SectionTile {...tile} colours={colours} active={false} />,
  );
  expect(idle.querySelector("canvas")).toBeNull();
  expect(idle.hasAttribute("data-glow")).toBe(true);
  expect(idle.getAttribute("data-look")).toBe("off");
  const active = render(<SectionTile {...tile} colours={colours} active />);
  expect(active.querySelector("canvas")).toBeNull();
  expect(active.getAttribute("data-look")).toBe("on");
});
