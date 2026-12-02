// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { paintedWithinMs, whenPainted } from "../src/frame/painted";

// When a page in its frame says it's ready: once it has painted with its
// fonts, or after a cap when it gets no animation frames.

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let fontsAskedAt: number[];
let loadFonts: () => void;
let startedLayout: boolean;

/** Runs the animation frames asked for so far, as the next one would. */
function paint() {
  const now = [...frames.values()];
  frames.clear();
  for (const callback of now) callback(performance.now());
}

beforeEach(() => {
  vi.useFakeTimers();
  frames = new Map();
  nextFrame = 0;
  fontsAskedAt = [];
  startedLayout = false;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const ready = new Promise<void>((resolve) => (loadFonts = resolve));
  Object.defineProperty(document.body, "offsetHeight", {
    configurable: true,
    get: () => {
      startedLayout = true;
      return 0;
    },
  });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    get: () => {
      fontsAskedAt.push(nextFrame);
      return { ready: startedLayout ? ready : Promise.resolve() };
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (document as { fonts?: unknown }).fonts;
  delete (document.body as { offsetHeight?: unknown }).offsetHeight;
});

it("starts font loading with layout, then allows a paint after the fonts load", async () => {
  const done = vi.fn();
  whenPainted(done);
  // The fonts are asked about only once the first frame has laid it out.
  expect(fontsAskedAt).toEqual([]);
  paint();
  expect(fontsAskedAt).toEqual([1]);
  expect(startedLayout).toBe(true);
  await Promise.resolve();
  paint();
  expect(done).not.toHaveBeenCalled();
  loadFonts();
  await Promise.resolve();
  paint();
  expect(done).not.toHaveBeenCalled();
  paint();
  expect(done).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(paintedWithinMs);
  expect(done).toHaveBeenCalledOnce();
});

it("says it after the cap when no frame comes", async () => {
  const done = vi.fn();
  whenPainted(done);
  await vi.advanceTimersByTimeAsync(paintedWithinMs - 1);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalledOnce();
  // The frames that come later don't say it again.
  paint();
  loadFonts();
  await Promise.resolve();
  paint();
  expect(done).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
});

it("says it after the cap while the fonts are still loading", async () => {
  const done = vi.fn();
  whenPainted(done);
  paint();
  await vi.advanceTimersByTimeAsync(paintedWithinMs);
  expect(done).toHaveBeenCalledOnce();
  loadFonts();
  await Promise.resolve();
  paint();
  expect(done).toHaveBeenCalledOnce();
});

it("says nothing once cancelled, as an effect's cleanup does", async () => {
  const done = vi.fn();
  const cancel = whenPainted(done);
  paint();
  cancel();
  loadFonts();
  await vi.advanceTimersByTimeAsync(paintedWithinMs);
  paint();
  expect(done).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
});

it("waits for two frames where there is no font loading", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    get: () => undefined,
  });
  const done = vi.fn();
  whenPainted(done);
  paint();
  expect(done).not.toHaveBeenCalled();
  paint();
  expect(done).toHaveBeenCalledOnce();
});
