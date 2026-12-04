// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Marquee } from "../src/marquee";

// A title too long for its tile scrolls, and one that fits, or any under
// Reduce motion, stays still with an ellipsis.

let root: Root;
let container: HTMLDivElement;
const animate = vi.fn(() => ({ cancel: vi.fn() }));

// jsdom lays nothing out: the text's width and the tile's room for it.
function laidOut(width: number, room: number) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room);
}

async function render(text: string) {
  await act(async () => {
    root.render(<Marquee text={text} className="text-[13px]" />);
  });
  return container.firstElementChild as HTMLElement;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  animate.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

describe("a marquee", () => {
  it("stays still with an ellipsis where the text fits", async () => {
    laidOut(80, 120);
    const box = await render("Slow Horses");
    expect(box.className).toContain("text-ellipsis");
    expect(box.querySelectorAll("[aria-hidden]")).toHaveLength(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it("scrolls text too long for its room on to a copy a screen reader skips, resting at its start", async () => {
    laidOut(268, 120);
    const box = await render("The Long Way Round, Season 2, Episode 4");
    expect(box.className).not.toContain("text-ellipsis");
    const copy = box.querySelector("[aria-hidden=true]");
    expect(copy?.textContent).toBe("The Long Way Round, Season 2, Episode 4");
    expect(animate).toHaveBeenCalledTimes(1);
    // 268 px and a 32 px gap at 30 px a second, after a 3 s rest.
    const [frames, timing] = animate.mock.calls[0] as unknown as [
      Keyframe[],
      KeyframeAnimationOptions,
    ];
    expect(timing).toEqual({ duration: 13_000, iterations: Infinity });
    expect(frames).toEqual([
      { transform: "translateX(0)" },
      { transform: "translateX(0)", offset: 3_000 / 13_000 },
      { transform: "translateX(-300px)" },
    ]);
  });

  it("stays still under Reduce motion, and scrolls once it's off", async () => {
    document.documentElement.dataset.motion = "reduced";
    laidOut(268, 120);
    const box = await render("The Long Way Round, Season 2, Episode 4");
    expect(box.className).toContain("text-ellipsis");
    expect(box.querySelectorAll("[aria-hidden]")).toHaveLength(0);
    expect(animate).not.toHaveBeenCalled();

    await act(async () => {
      delete document.documentElement.dataset.motion;
    });
    expect(box.querySelector("[aria-hidden=true]")).not.toBeNull();
    expect(animate).toHaveBeenCalledTimes(1);
  });
});
