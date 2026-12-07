// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppsPage, type ListedApp } from "../src/apps-page";

const apps: ListedApp[] = ["First", "Second", "Third"].map((name) => ({
  id: `sanctum.example.${name.toLowerCase()}`,
  name,
  icon: { glyph: "sparkles", color: "ember" },
  onOpen() {},
}));
const initial = apps.map((app) => app.id);
const saved = vi.fn();
let root: Root;
let container: HTMLDivElement;
let systemReducesMotion = true;

function Page() {
  const [pins, setPins] = useState(initial);
  return (
    <AppsPage
      apps={apps}
      pins={pins}
      onPins={(next) => {
        saved(next);
        setPins(next);
      }}
    />
  );
}

const button = (name: string) =>
  container.querySelector<HTMLButtonElement>(
    `button[aria-label="Unpin ${name}"]`,
  )!;
const names = () =>
  [
    ...container.querySelectorAll(
      'li:not([aria-hidden]) > button[aria-label^="Unpin "]',
    ),
  ].map((element) => element.getAttribute("aria-label"));

// jsdom has no layout, pointer capture, observers or animation timeline.
// Supply those browser boundaries; the drag sensor and sorting run unchanged.
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
const animations: { dropping: boolean; duration: unknown }[] = [];
const animate = vi.fn(function (
  this: Element,
  _frames: Keyframe[] | PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
) {
  animations.push({
    dropping: this.hasAttribute("data-dnd-dropping"),
    duration: options.duration,
  });
  return { finished: Promise.resolve(), cancel() {}, finish() {}, pause() {} };
});
const browserApis = [
  [Element.prototype, "setPointerCapture", () => {}],
  [Element.prototype, "releasePointerCapture", () => {}],
  [Element.prototype, "getAnimations", () => []],
  [Element.prototype, "animate", animate],
  [Document.prototype, "getAnimations", () => []],
  [
    Document.prototype,
    "elementFromPoint",
    (x: number, y: number) => {
      return (
        [...container.querySelectorAll("li:not([data-dnd-dragging])")].find(
          (element) => {
            const rect = element.getBoundingClientRect();
            return (
              x >= rect.left &&
              x <= rect.right &&
              y >= rect.top &&
              y <= rect.bottom
            );
          },
        ) ?? document.body
      );
    },
  ],
] as const;
const descriptors = browserApis.map(([prototype, key]) =>
  Object.getOwnPropertyDescriptor(prototype, key),
);

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
  });
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") && systemReducesMotion,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.tagName !== "LI") return new DOMRect(0, 0, 600, 400);
      const siblings = [...this.parentElement!.children].filter(
        (element) => !element.hasAttribute("data-dnd-dragging"),
      );
      const index = Math.max(0, siblings.indexOf(this));
      const style = (this as HTMLElement).style;
      const x = this.hasAttribute("data-dnd-dragging")
        ? Number.parseFloat(style.getPropertyValue("--dnd-left")) || 0
        : 20 + index * 120;
      const translate = style.getPropertyValue("--dnd-translate");
      return new DOMRect(x + (Number.parseFloat(translate) || 0), 20, 100, 100);
    },
  );
  // These APIs are absent in jsdom, so restore their descriptors ourselves.
  for (const [prototype, key, value] of browserApis) {
    Object.defineProperty(prototype, key, { configurable: true, value });
  }
  document.documentElement.dataset.motion = "full";
  saved.mockClear();
  animate.mockClear();
  animations.length = 0;
  systemReducesMotion = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    await import("../src/pinned-apps-grid");
    root.render(<Page />);
  });
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((element) => element.textContent === "Pin apps")!
      .click(),
  );
  await vi.waitFor(() =>
    expect(button("First").getAttribute("aria-describedby")).toBeTruthy(),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete document.documentElement.dataset.motion;
  browserApis.forEach(([prototype, key], index) => {
    const descriptor = descriptors[index];
    if (descriptor) Object.defineProperty(prototype, key, descriptor);
    else Reflect.deleteProperty(prototype, key);
  });
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function pointer(
  target: EventTarget,
  type: string,
  x: number,
  after?: () => void,
) {
  return act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: x,
        clientY: 70,
      }),
    );
    after?.();
    await vi.advanceTimersByTimeAsync(50);
  });
}

async function drag() {
  await pointer(button("First"), "pointerdown", 70);
  await pointer(document.body, "pointermove", 90);
  await vi.waitFor(() =>
    expect(container.querySelector("li[data-dragging]")).not.toBeNull(),
  );
  await pointer(document.body, "pointermove", 200);
  await vi.waitFor(() =>
    expect(names().slice(0, 2)).toEqual(["Unpin Second", "Unpin First"]),
  );
  expect(saved).not.toHaveBeenCalled();
}

it.each([true, false])(
  "saves a pointer drop once without unpinning with system Reduce motion %s",
  async (systemStill) => {
    systemReducesMotion = systemStill;
    await drag();
    // Pointer capture sends the browser's click to the body after a drag.
    const click = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
    });
    await pointer(document.body, "pointerup", 200, () =>
      document.body.dispatchEvent(click),
    );
    expect(click.defaultPrevented).toBe(true);
    await vi.waitFor(() =>
      expect(saved).toHaveBeenCalledExactlyOnceWith([
        initial[1],
        initial[0],
        initial[2],
      ]),
    );
    expect(names()).toEqual(["Unpin Second", "Unpin First", "Unpin Third"]);
    expect(animations).toEqual(
      expect.arrayContaining([
        { dropping: false, duration: 250 },
        { dropping: true, duration: 250 },
      ]),
    );
  },
);

it.each([true, false])(
  "follows the client's Reduce motion switch with system Reduce motion %s",
  async (systemStill) => {
    systemReducesMotion = systemStill;
    await act(async () => {
      document.documentElement.dataset.motion = "reduced";
    });
    await drag();
    await pointer(document.body, "pointerup", 200);
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(animate).not.toHaveBeenCalled();
  },
);

it("restores the order after Escape without saving the canceled drag", async () => {
  await drag();
  await act(async () =>
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  await pointer(document.body, "pointerup", 200);
  await vi.waitFor(() =>
    expect(names()).toEqual(["Unpin First", "Unpin Second", "Unpin Third"]),
  );
  expect(saved).not.toHaveBeenCalled();
});

it("unpins on a short pointer press below the drag distance", async () => {
  const first = button("First");
  await pointer(first, "pointerdown", 70);
  await pointer(first, "pointermove", 74);
  expect(container.querySelector("li[data-dragging]")).toBeNull();
  await pointer(first, "pointerup", 74);
  await act(async () =>
    first.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
    ),
  );
  expect(saved).toHaveBeenCalledExactlyOnceWith([initial[1], initial[2]]);
  expect(names()).toEqual(["Unpin Second", "Unpin Third"]);
});
