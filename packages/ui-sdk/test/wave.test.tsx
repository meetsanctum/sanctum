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
let frames: Map<number, FrameRequestCallback>;
let strokes: { colour: string; width: number; shape: Shape }[];
let resize: () => void;
let setVisible: (visible: boolean) => void;

class Shape {
  ys: number[] = [];
  moveTo(_x: number, y: number) {
    this.ys.push(y);
  }
  lineTo(_x: number, y: number) {
    this.ys.push(y);
  }
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  frames = new Map();
  strokes = [];
  let nextId = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = ++nextId;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("Path2D", Shape);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        setVisible = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  // jsdom lays nothing out and has no canvas: the wave is 480 by 120, and
  // its context records what each stroke draws.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    const ctx = {
      strokeStyle: "",
      globalAlpha: 1,
      lineWidth: 1,
      setTransform() {},
      clearRect() {},
      stroke: (shape: Shape) =>
        strokes.push({ colour: ctx.strokeStyle, width: ctx.lineWidth, shape }),
    };
    return ctx as never;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container.appendChild(document.createElement("div")));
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
  const due = [...frames];
  for (const [id, cb] of due) {
    if (frames.delete(id)) cb(at);
  }
}

it("is hidden from screen readers", async () => {
  await act(async () => root.render(<Wave />));
  expect(container.querySelector("canvas")?.getAttribute("aria-hidden")).toBe(
    "true",
  );
});

it("draws every line three times a frame, and stops when it goes", async () => {
  await act(async () => root.render(<Wave state="speaking" level={0.5} />));
  expect(frames.size).toBe(1);
  nextFrame(16);
  expect(strokes).toHaveLength(15);
  nextFrame(33);
  expect(strokes).toHaveLength(30);
  expect(frames.size).toBe(1);

  await act(async () => root.render(<></>));
  expect(frames.size).toBe(0);
});

it("swings higher as a mounted wave hears a louder voice and switches to speaking", async () => {
  let now = 0;
  const swing = () => {
    for (let n = 0; n < 40; n++) {
      strokes.length = 0;
      nextFrame((now += 1000 / 60));
    }
    const { ys } = strokes.at(-1)!.shape;
    return Math.max(...ys) - Math.min(...ys);
  };

  await act(async () => root.render(<Wave state="listening" level={0} />));
  const quiet = swing();
  await act(async () => root.render(<Wave state="listening" level={0.5} />));
  const louder = swing();
  expect(louder).toBeGreaterThan(quiet * 2);
  await act(async () => root.render(<Wave state="speaking" level={0.5} />));
  expect(swing()).toBeGreaterThan(louder * 1.5);
});

it("pauses offscreen and schedules one frame on return", async () => {
  await act(async () => root.render(<Wave />));
  setVisible(false);
  expect(frames.size).toBe(0);
  setVisible(true);
  expect(frames.size).toBe(1);
  setVisible(true);
  expect(frames.size).toBe(1);
});

it("skips animation if the canvas has no drawing context", async () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
  await act(async () => root.render(<Wave />));
  expect(frames.size).toBe(0);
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
  expect(frames.size).toBe(0);
  expect(strokes).toHaveLength(15);

  setVisible(true);
  await act(async () => root.render(<Wave state="speaking" level={0} />));
  expect(strokes).toHaveLength(15);

  await act(async () => {
    document.documentElement.dataset.effects = "reduced";
  });
  expect(frames.size).toBe(0);
  expect(strokes).toHaveLength(20);
});

it("pauses and resumes a mounted wave as Reduce motion changes", async () => {
  await act(async () => root.render(<Wave />));
  expect(frames.size).toBe(1);

  await act(async () => {
    document.documentElement.dataset.motion = "reduced";
  });
  expect(frames.size).toBe(0);
  expect(strokes).toHaveLength(15);

  await act(async () => {
    delete document.documentElement.dataset.motion;
  });
  expect(frames.size).toBe(1);
});

it("redraws a still wave after its canvas changes size", async () => {
  document.documentElement.dataset.motion = "reduced";
  await act(async () => root.render(<Wave />));
  const canvas = container.querySelector("canvas")!;
  expect(canvas.width).toBe(480);

  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
  resize();
  expect(canvas.width).toBe(320);
  expect(canvas.height).toBe(120);
  expect(strokes).toHaveLength(30);
  resize();
  expect(strokes).toHaveLength(30);
});

it("sizes the canvas bitmap to the content box at the display density", async () => {
  const style = document.createElement("style");
  style.textContent = ".padded-wave { padding: 8px 16px 24px 4px; }";
  container.append(style);
  window.devicePixelRatio = 2;
  await act(async () => root.render(<Wave className="padded-wave" />));
  const canvas = container.querySelector("canvas")!;
  expect(canvas.width).toBe(920);
  expect(canvas.height).toBe(176);
});

it("refits and redraws a still wave as the display density changes", async () => {
  const queries: EventTarget[] = [];
  const matchMedia = vi.fn(() => {
    const query = new EventTarget();
    queries.push(query);
    return query;
  });
  vi.stubGlobal("matchMedia", matchMedia);
  document.documentElement.dataset.motion = "reduced";
  await act(async () => root.render(<Wave />));
  const canvas = container.querySelector("canvas")!;
  expect(matchMedia).toHaveBeenLastCalledWith("(resolution: 1dppx)");

  window.devicePixelRatio = 2;
  queries[0]!.dispatchEvent(new Event("change"));
  expect(canvas.width).toBe(960);
  expect(canvas.height).toBe(240);
  expect(strokes).toHaveLength(30);
  expect(strokes.at(-1)?.width).toBe(3);
  expect(matchMedia).toHaveBeenLastCalledWith("(resolution: 2dppx)");

  window.devicePixelRatio = 1;
  queries[1]!.dispatchEvent(new Event("change"));
  expect(canvas.width).toBe(480);
  expect(canvas.height).toBe(120);
  expect(strokes).toHaveLength(45);
  expect(strokes.at(-1)?.width).toBe(1.5);
});

it("redraws a still wave when its mode changes or it moves into another mode", async () => {
  document.documentElement.dataset.motion = "reduced";
  container.dataset.mode = "day";
  // Set colours on the canvas itself since jsdom does not inherit custom properties.
  const style = document.createElement("style");
  style.textContent = `
    [data-mode="day"] > div > canvas { --ink: #222326; --iris-text: #8944ab; --sky-text: #0071a4; }
    [data-mode="evening"] > div > canvas { --ink: #ffffff; --iris-text: #c468f5; --sky-text: #64d2ff; }
  `;
  container.append(style);
  await act(async () => root.render(<Wave />));
  expect(new Set(strokes.map(({ colour }) => colour))).toEqual(
    new Set(["#8944ab", "#0071a4", "#222326"]),
  );

  await act(async () => {
    container.dataset.mode = "evening";
  });
  expect(strokes).toHaveLength(30);
  expect(new Set(strokes.slice(15).map(({ colour }) => colour))).toEqual(
    new Set(["#c468f5", "#64d2ff", "#ffffff"]),
  );

  await act(async () => {
    container.dataset.mode = "evening";
  });
  expect(strokes).toHaveLength(30);

  const canvas = container.querySelector("canvas")!;
  const wrapper = document.createElement("div");
  wrapper.dataset.mode = "day";
  await act(async () => {
    wrapper.append(canvas.parentElement!);
    container.append(wrapper);
  });
  expect(strokes).toHaveLength(45);
  expect(new Set(strokes.slice(30).map(({ colour }) => colour))).toEqual(
    new Set(["#8944ab", "#0071a4", "#222326"]),
  );
});
