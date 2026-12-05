// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Media } from "../src/media";
import { MediaPlaying } from "../src/media-detail";
import { mediaPlayer } from "./place-pages-fixtures";

let container: HTMLDivElement;
let root: Root;
let width: number;
let height: number;
let headingHeight: number;
const observers = new Set<MeasuredObserver>();

class MeasuredObserver {
  readonly elements = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {
    observers.add(this);
  }
  observe(element: Element) {
    this.elements.add(element);
  }
  unobserve(element: Element) {
    this.elements.delete(element);
  }
  disconnect() {
    this.elements.clear();
    observers.delete(this);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", MeasuredObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(0), 16),
  );
  vi.stubGlobal("cancelAnimationFrame", (frame: number) =>
    window.clearTimeout(frame),
  );
  width = 420;
  height = 543;
  headingHeight = 60;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("[data-slot=scroll-area-viewport]") ? height : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("[data-slot=overlay-backdrop]")
        ? width
        : Math.min(width - 48, 640);
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      if (!this.isConnected) return 0;
      if (this.classList.contains("pb-5")) return headingHeight;
      return this.parentElement?.classList.contains("max-w-160") &&
        this.querySelector("button")
        ? 200
        : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(
        0,
        this.matches("[data-slot=scroll-area-viewport]") ? 64 : 0,
        width,
        height,
      );
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  expect(observers.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function render() {
  const device = mediaPlayer("tv", "Living Room TV", "office", {
    activity: "paused",
    media: { title: "The Long Way Round" },
  });
  await act(async () => {
    root.render(
      <div className="veil-glass">
        <div data-slot="overlay-backdrop" />
        <div data-slot="scroll-area-viewport">
          <MediaPlaying
            name={device.name}
            device={device}
            capability={device.capabilities[0] as Media}
            disabled={false}
            artwork="blob:artwork"
            isArtworkMissing={false}
            onArtworkError={() => {}}
            onCommand={() => {}}
          />
        </div>
      </div>,
    );
  });
}

const viewport = () =>
  container.querySelector("[data-slot=scroll-area-viewport]")!;
const page = () =>
  viewport().querySelector<HTMLElement>('[style*="--artwork-shape"]')!;
const controls = () => page().style.getPropertyValue("--controls");
const image = () => container.querySelector("img")!;
const heading = () => page().querySelector<HTMLElement>(".pb-5")!;

async function resize(element: Element) {
  await act(async () => {
    for (const observer of observers) {
      if (observer.elements.has(element)) {
        observer.callback([], observer as unknown as ResizeObserver);
      }
    }
    vi.advanceTimersByTime(16);
  });
}

describe("Playing's measured artwork placement", () => {
  it("responds to the viewport and the stacked title's height", async () => {
    await render();
    expect(image().closest("[data-slot=overlay-backdrop]")).not.toBeNull();
    expect(controls()).toBe("260px");

    width = 729;
    height = 620;
    await resize(viewport());
    expect(image().classList).toContain("rounded-xl");
    expect(image().closest("[data-slot=scroll-area-viewport]")).not.toBeNull();

    headingHeight = 260;
    await resize(heading());
    expect(image().classList).toContain("rounded-lg");
    expect(controls()).toBe("460px");

    headingHeight = 60;
    await resize(heading());
    expect(image().classList).toContain("rounded-xl");
    expect(controls()).toBe("260px");

    height = 435;
    await resize(viewport());
    expect(image().classList).toContain("rounded-lg");
  });

  it("keeps measuring the current heading after artwork loads in a row", async () => {
    width = 729;
    height = 435;
    await render();
    expect(image().classList).toContain("rounded-lg");

    Object.defineProperties(image(), {
      naturalWidth: { value: 200 },
      naturalHeight: { value: 200 },
    });
    await act(async () => image().dispatchEvent(new Event("load")));
    const rowHeading = heading();

    height = 620;
    await resize(viewport());
    expect(image().classList).toContain("rounded-xl");
    expect(rowHeading.isConnected).toBe(false);
    expect(controls()).toBe("260px");

    headingHeight = 120;
    await resize(heading());
    expect(controls()).toBe("320px");
    await resize(viewport());
    expect(controls()).toBe("320px");
    expect(image().classList).toContain("rounded-xl");
  });
});
