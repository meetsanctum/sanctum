// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { solidCarbon, VeilGlass, type VeilTint } from "../src/veil";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (tint: VeilTint | null) =>
  act(async () => root.render(<VeilGlass tint={tint} />));
const glass = () => container.querySelector<HTMLElement>(".veil-glass")!;
const layers = () => [
  ...container.querySelectorAll<HTMLElement>("[data-tint]"),
];
const current = () => layers().at(-1)!;
const advance = (ms: number) => act(async () => vi.advanceTimersByTime(ms));

it.each<VeilTint>([
  solidCarbon,
  { kind: "colour", value: "#123456" },
  { kind: "field", value: "data:image/png;base64,picture" },
])("shows the opening $kind tint without a fade", async (tint) => {
  await show(tint);

  expect(current().getAttribute("data-tint")).toBe(tint.value);
  expect(current().classList.contains("animate-in")).toBe(false);
  expect(current().classList.contains("opacity-0")).toBe(false);
  expect(glass().hasAttribute("data-solid")).toBe(tint.kind === "solid");
});

it("cross-fades later tints and keeps the glass blurred until solid covers it", async () => {
  await show({ kind: "colour", value: "#123456" });
  await show(solidCarbon);

  expect(layers()).toHaveLength(2);
  expect(layers()[0]!.classList.contains("opacity-0")).toBe(true);
  expect(current().classList.contains("animate-in")).toBe(true);
  expect(current().classList.contains("duration-600")).toBe(true);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  await advance(599);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  await advance(101);
  expect(layers()).toHaveLength(1);
  expect(glass().hasAttribute("data-solid")).toBe(true);
  expect(glass().classList.contains("data-solid:backdrop-filter-none")).toBe(
    true,
  );
  expect(
    glass().classList.contains("data-solid:[-webkit-backdrop-filter:none]"),
  ).toBe(true);
});

it.each<VeilTint | null>([
  null,
  { kind: "colour", value: "#123456" },
  { kind: "field", value: "data:image/png;base64,picture" },
])("restores blur as soon as solid changes to %j", async (tint) => {
  await show(solidCarbon);
  expect(glass().hasAttribute("data-solid")).toBe(true);

  await show(tint);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  expect(layers()[0]!.classList.contains("opacity-0")).toBe(true);
  if (tint) expect(current().classList.contains("animate-in")).toBe(true);
  await advance(700);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  expect(layers()).toHaveLength(tint ? 1 : 0);
});

it("fades a tint added after opening without one", async () => {
  await show(null);
  expect(layers()).toHaveLength(0);

  await show(solidCarbon);
  expect(current().classList.contains("animate-in")).toBe(true);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  await advance(700);
  expect(glass().hasAttribute("data-solid")).toBe(true);
});

it("cancels solid's pending blur change when another tint replaces it", async () => {
  await show(null);
  await show(solidCarbon);
  await advance(300);
  await show({ kind: "colour", value: "#123456" });
  await advance(400);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  expect(layers()).toHaveLength(2);
  await advance(300);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  expect(layers()).toHaveLength(1);
});

it("keeps blur while returning to a solid tint that is still fading out", async () => {
  await show(solidCarbon);
  await show(null);
  await advance(300);
  await show(solidCarbon);

  expect(glass().hasAttribute("data-solid")).toBe(false);
  expect(current().classList.contains("animate-in")).toBe(true);
  await advance(400);
  expect(glass().hasAttribute("data-solid")).toBe(false);
  await advance(300);
  expect(glass().hasAttribute("data-solid")).toBe(true);
});
