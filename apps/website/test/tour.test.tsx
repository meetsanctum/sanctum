// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Tour } from "../src/app/tour";

const image = { src: "/shot.webp", width: 300, height: 200 };
const stops = [
  { id: "home", alt: "Home", image },
  { id: "lights", alt: "Lights", image },
  { id: "moods", alt: "Moods", image },
  { id: "devices", alt: "Add devices", image },
] as const;

const rowWidth = 400;
const slideWidth = 300;
let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);

  // Give Embla the measurements of a narrow row since jsdom has no layout.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.classList.contains("tour-slide") ? slideWidth : rowWidth;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      let left = 0;
      for (
        let slide = this.previousElementSibling;
        slide;
        slide = slide.previousElementSibling
      )
        left += slideWidth;
      return left;
    },
  );

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <>
        <Tour label="App screenshots" stops={stops} />
        <style>{".tour-slide { margin-right: 0; }"}</style>
      </>,
    ),
  );

  // jsdom exposes the dialog element but lacks its native open and close.
  const dialog = container.querySelector("dialog")!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function button(label: string) {
  return container.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  )!;
}

function click(element: HTMLButtonElement) {
  return act(async () => element.click());
}

function press(element: HTMLElement, key: string) {
  return act(async () =>
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })),
  );
}

it("updates the row arrows as the carousel reaches either end", async () => {
  const previous = button("Previous shots");
  const next = button("Next shots");
  expect(previous.disabled).toBe(true);
  for (let index = 1; index < stops.length; index++) {
    expect(next.disabled).toBe(false);
    await click(next);
  }
  expect(previous.disabled).toBe(false);
  expect(next.disabled).toBe(true);

  await click(previous);
  expect(next.disabled).toBe(false);
});

it("brings the last lightbox shot into view and focuses its thumbnail on close", async () => {
  const thumbnails =
    container.querySelectorAll<HTMLButtonElement>(".tour-open");
  const first = thumbnails[0]!;
  const last = thumbnails[thumbnails.length - 1]!;
  const dialog = container.querySelector("dialog")!;
  expect(dialog.querySelector("img")).toBeNull();
  first.focus();
  await click(first);
  for (let index = 1; index < stops.length; index++)
    await press(dialog, "ArrowRight");
  expect(dialog.querySelector("img")?.alt).toBe("Add devices");

  await click(button("Close"));
  expect(dialog.open).toBe(false);
  expect(dialog.querySelector("img")).toBeNull();
  expect(document.activeElement).toBe(last);
  expect(
    container.querySelector<HTMLElement>(".tour-row")?.style.transform,
  ).toBe(`translate3d(${rowWidth - stops.length * slideWidth}px,0px,0px)`);
});

it("keeps lightbox arrows available to the keyboard at the ends", async () => {
  await click(container.querySelector<HTMLButtonElement>(".tour-open")!);
  const dialog = container.querySelector("dialog")!;
  const previous = button("Previous shot");
  const next = button("Next shot");
  next.focus();
  for (let index = 1; index < stops.length; index++) await click(next);
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.disabled).toBe(false);
  expect(document.activeElement).toBe(next);
  await click(next);
  expect(dialog.querySelector("img")?.alt).toBe("Add devices");
  await press(next, "ArrowLeft");
  expect(dialog.querySelector("img")?.alt).toBe("Moods");

  previous.focus();
  await click(previous);
  await click(previous);
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  expect(previous.disabled).toBe(false);
  expect(document.activeElement).toBe(previous);
  await press(previous, "ArrowRight");
  expect(dialog.querySelector("img")?.alt).toBe("Lights");
});
