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
      className={cn("block h-30 w-120 max-w-full", className)}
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
  let colours = coloursOf(el);
  let still = isMotionReduced();
  let fringes = !isEffectsReduced();
  let amplitude = STILL_AMPLITUDE;
  let phase = 0;
  let last = 0;
  let id = 0;
  let shown = true;

  const draw = () => {
    if (!ctx || el.width === 0 || el.height === 0) return;
    drawWave(ctx, {
      width: el.width,
      height: el.height,
      ratio: window.devicePixelRatio || 1,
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
    if (still) {
      pause();
      draw();
    } else if (!shown) pause();
    else if (!id) {
      last = 0;
      id = requestAnimationFrame(frame);
    }
  };

  // The canvas's pixels follow its size on screen; resizing clears them.
  const fit = () => {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(el.clientWidth * ratio);
    const height = Math.round(el.clientHeight * ratio);
    if (width === el.width && height === el.height) return false;
    el.width = width;
    el.height = height;
    return true;
  };

  const sized =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (fit() && still) draw();
        });
  sized?.observe(el);

  const seen =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          shown = entries.at(-1)?.isIntersecting ?? true;
          settle();
        });
  seen?.observe(el);

  // Day and Evening are a data-mode on any element above it; Reduce effects
  // and Reduce motion are on <html>.
  const settings = new MutationObserver(() => {
    colours = coloursOf(el);
    still = isMotionReduced();
    fringes = !isEffectsReduced();
    settle();
  });
  settings.observe(document.documentElement, {
    subtree: true,
    attributeFilter: ["data-mode", "data-effects", "data-motion"],
  });

  fit();
  settle();

  return () => {
    pause();
    sized?.disconnect();
    seen?.disconnect();
    settings.disconnect();
  };
}
