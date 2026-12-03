import { cn } from "cn";
import { useEffect, useRef } from "react";

import { isEffectsReduced } from "../reduce-effects";
import { isMotionReduced } from "../reduce-motion";
import {
  amplitudeFor,
  drawWave,
  ease,
  STILL_AMPLITUDE,
  turn,
  type WaveColours,
  type WaveState,
} from "./curves";

export type { WaveState } from "./curves";

export interface WaveProps {
  /** Listening swings lower than speaking. */
  state?: WaveState;
  /** The voice's loudness now, 0 to 1; the wave eases towards it. */
  level?: number;
  /** Sizes and places it; 480 by 120 unless it says otherwise. */
  className?: string;
}

interface Voice {
  state: WaveState;
  level: number;
}

/**
 * A voice drawn as a few thin lines in the ink, fringed in Iris and Sky,
 * moving with its level. A screen reader skips it: the words beside it say
 * what it shows. Under Reduce motion it holds still; under Reduce effects
 * it draws the ink alone.
 */
export function Wave({ state = "listening", level = 0, className }: WaveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const voice = useRef<Voice>({ state, level });

  useEffect(() => {
    voice.current = { state, level };
  }, [state, level]);

  useEffect(() => {
    if (!canvas.current) return;
    return runWave(canvas.current, () => voice.current);
  }, []);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className={cn("block aspect-[4/1] h-30 w-120 max-w-full", className)}
      // Its size on screen never follows its pixels, which follow its size:
      // given no size, it is 480 by 120, and given a width, a quarter as tall.
      style={{ contain: "size", containIntrinsicSize: "480px 120px" }}
    />
  );
}

/** The ink and the fringes' colours where the canvas sits, by its mode. */
function coloursOf(el: Element): WaveColours {
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    ink: read("--ink", "#222326"),
    iris: read("--iris-text", "#8944ab"),
    sky: read("--sky-text", "#0071a4"),
  };
}

/**
 * Draws the wave on `el` each frame while it is on screen. Under Reduce
 * motion it draws once, and again only when its size, mode or Reduce
 * effects change. Returns what stops it.
 */
function runWave(el: HTMLCanvasElement, voice: () => Voice) {
  const ctx = el.getContext("2d");
  if (!ctx) return;
  let colours = coloursOf(el);
  let still = isMotionReduced();
  let fringes = !isEffectsReduced();
  let ratio = window.devicePixelRatio || 1;
  let amplitude = STILL_AMPLITUDE;
  let phase = 0;
  let last = 0;
  let id = 0;
  let shown = true;

  const draw = () => {
    if (el.width === 0 || el.height === 0) return;
    drawWave(ctx, {
      width: el.width,
      height: el.height,
      ratio,
      amplitude: still ? STILL_AMPLITUDE : amplitude,
      phase,
      colours,
      fringes,
    });
  };

  const frame = (now: number) => {
    // A long gap, such as a hidden tab's, moves it on by little.
    const ms = last ? Math.min(now - last, 100) : 1000 / 60;
    last = now;
    const { state, level } = voice();
    amplitude = ease(amplitude, amplitudeFor(state, level), ms);
    phase = turn(phase, ms);
    draw();
    id = requestAnimationFrame(frame);
  };

  const pause = () => {
    if (id) cancelAnimationFrame(id);
    id = 0;
  };

  // Moving and on screen, it draws each frame; otherwise it rests.
  const settle = () => {
    if (still || !shown) pause();
    else if (!id) {
      last = 0;
      id = requestAnimationFrame(frame);
    }
  };

  // The canvas's pixels follow its size on screen; resizing clears them.
  const fit = () => {
    const density = window.devicePixelRatio || 1;
    const style = getComputedStyle(el);
    const horizontalPadding =
      (parseFloat(style.paddingLeft) || 0) +
      (parseFloat(style.paddingRight) || 0);
    const verticalPadding =
      (parseFloat(style.paddingTop) || 0) +
      (parseFloat(style.paddingBottom) || 0);
    const width = Math.round(
      Math.max(0, el.clientWidth - horizontalPadding) * density,
    );
    const height = Math.round(
      Math.max(0, el.clientHeight - verticalPadding) * density,
    );
    const changed =
      density !== ratio || width !== el.width || height !== el.height;
    ratio = density;
    if (width !== el.width) el.width = width;
    if (height !== el.height) el.height = height;
    return changed;
  };

  const refit = () => {
    if (fit() && still) draw();
  };

  const sized =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit);
  sized?.observe(el);

  // A display's density can change without changing the canvas's CSS size.
  let resolution: MediaQueryList | undefined;
  const watchDensity = () => {
    resolution = window.matchMedia?.(`(resolution: ${ratio}dppx)`);
    resolution?.addEventListener("change", densityChanged, { once: true });
  };
  const densityChanged = () => {
    refit();
    watchDensity();
  };

  const seen =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          shown = entries.at(-1)?.isIntersecting ?? true;
          settle();
        });
  seen?.observe(el);

  // The mode can change on an existing ancestor or when the wave moves.
  // Reduce effects and Reduce motion are set on <html>.
  const root = document.documentElement;
  const settings = new MutationObserver((records) => {
    const refreshColours = records.some(
      ({ attributeName, target, oldValue, addedNodes }) =>
        target.contains(el) &&
        ((attributeName === "data-mode" &&
          target instanceof Element &&
          target.getAttribute("data-mode") !== oldValue) ||
          (addedNodes.length > 0 &&
            Array.from(addedNodes).some((node) => node.contains(el)))),
    );
    if (
      !refreshColours &&
      !records.some(
        ({ target, attributeName }) =>
          target === root &&
          (attributeName === "data-motion" || attributeName === "data-effects"),
      )
    )
      return;

    const previousColours = colours;
    const wasStill = still;
    const hadFringes = fringes;
    if (refreshColours) colours = coloursOf(el);
    still = isMotionReduced();
    fringes = !isEffectsReduced();
    if (still !== wasStill) settle();
    if (
      still &&
      (!wasStill ||
        fringes !== hadFringes ||
        colours.ink !== previousColours.ink ||
        (fringes &&
          (colours.iris !== previousColours.iris ||
            colours.sky !== previousColours.sky)))
    )
      draw();
  });
  settings.observe(root, {
    subtree: true,
    childList: true,
    attributeFilter: ["data-mode", "data-effects", "data-motion"],
    attributeOldValue: true,
  });

  fit();
  watchDensity();
  if (still) draw();
  settle();

  return () => {
    pause();
    sized?.disconnect();
    resolution?.removeEventListener("change", densityChanged);
    seen?.disconnect();
    settings.disconnect();
  };
}
