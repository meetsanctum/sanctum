// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Wave } from "../src/wave/wave";

// The wave on a page: it draws a frame each time the browser paints, holds
// still under Reduce motion, drops its fringes under Reduce effects, and
// stops when it goes.

let container: HTMLDivElement;
let root: Root;
let frames: FrameRequestCallback[];
let strokes: string[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  frames = [];
  strokes = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal(
    "Path2D",
    class {
      moveTo() {}
      lineTo() {}
    },
  );
  // jsdom lays nothing out and has no canvas: the wave is 480 by 120, and
  // its context only records what each stroke was drawn in.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      const ctx = {
        strokeStyle: "",
        globalAlpha: 1,
        lineWidth: 1,
        setTransform() {},
        clearRect() {},
        stroke: () => strokes.push(ctx.strokeStyle),
      };
      return ctx as never;
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.effects;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function nextFrame(at: number) {
  const due = frames.splice(0);
  for (const cb of due) cb(at);
}

it("is hidden from screen readers", async () => {
  await act(async () => root.render(<Wave />));
  expect(container.querySelector("canvas")?.getAttribute("aria-hidden")).toBe(
    "true",
  );
});

it("draws every line three times a frame, and stops when it goes", async () => {
  await act(async () => root.render(<Wave state="speaking" level={0.5} />));
  expect(frames).toHaveLength(1);
  nextFrame(16);
  expect(strokes).toHaveLength(15);
  nextFrame(33);
  expect(strokes).toHaveLength(30);
  expect(frames).toHaveLength(1);

  await act(async () => root.render(<></>));
  expect(cancelAnimationFrame).toHaveBeenCalled();
});

it("draws the ink alone under Reduce effects", async () => {
  document.documentElement.dataset.effects = "reduced";
  await act(async () => root.render(<Wave />));
  nextFrame(16);
  expect(strokes).toHaveLength(5);
});

it("holds still under Reduce motion, drawing again only when its look changes", async () => {
  document.documentElement.dataset.motion = "reduced";
  await act(async () => root.render(<Wave state="speaking" level={1} />));
  expect(frames).toHaveLength(0);
  expect(strokes).toHaveLength(15);

  await act(async () => root.render(<Wave state="speaking" level={0} />));
  expect(strokes).toHaveLength(15);

  await act(async () => {
    document.documentElement.dataset.effects = "reduced";
  });
  expect(frames).toHaveLength(0);
  expect(strokes).toHaveLength(20);
});
