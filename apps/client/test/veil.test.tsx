// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Veil } from "../src/veil";

// The veil's title fills the width between its margins on one line, no
// taller than half the screen. jsdom lays nothing out, so each character of
// the title here is half its font size wide, scaled by the font's width, and
// the room for it is the width the test gives.

let root: Root;
let container: HTMLDivElement;
let room: number;
let fontWidth: number;

beforeEach(() => {
  room = 1152;
  fontWidth = 1;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return (
        (parseFloat(this.style.fontSize) *
          ((this.querySelector("p") ?? this).textContent?.length ?? 0) *
          fontWidth) /
          2 || 0
      );
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => room,
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const title = () =>
  container.querySelector<HTMLParagraphElement>("[role=status] p")!
    .parentElement!;

// What a screen reader reads: the text outside anything aria-hidden.
function read(node: Node): string {
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") {
    return "";
  }
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  return [...node.childNodes].map(read).join("");
}

describe("the veil's title", () => {
  it("fills the width on one line, and again when the window changes size", async () => {
    vi.stubGlobal("innerHeight", 730);
    await act(async () => root.render(<Veil busy title="Reconnecting" />));
    expect(title().style.fontSize).toBe(`${(100 * 1152) / 600}px`);

    room = 320;
    await act(async () => window.dispatchEvent(new Event("resize")));
    expect(title().style.fontSize).toBe(`${(100 * 320) / 600}px`);
  });

  it("fits a longer title when the message changes without a resize", async () => {
    vi.stubGlobal("innerHeight", 730);
    await act(async () => root.render(<Veil busy title="Updating" />));
    expect(title().style.fontSize).toBe(`${(100 * 1152) / 400}px`);

    await act(async () => root.render(<Veil busy title="Reconnecting" />));
    expect(title().style.fontSize).toBe(`${(100 * 1152) / 600}px`);
  });

  it("fits again when the loaded font is wider without a resize", async () => {
    vi.stubGlobal("innerHeight", 730);
    let loaded!: () => void;
    const ready = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      get: () => ({ ready }),
    });
    try {
      await act(async () => root.render(<Veil busy title="Reconnecting" />));
      expect(title().style.fontSize).toBe(`${(100 * 1152) / 600}px`);

      fontWidth = 1.5;
      await act(async () => loaded());
      expect(title().style.fontSize).toBe(`${(100 * 1152) / 900}px`);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("is no taller than half the screen", async () => {
    room = 1840;
    vi.stubGlobal("innerHeight", 400);
    await act(async () => root.render(<Veil busy title="Updating" />));
    expect(title().style.fontSize).toBe("200px");
  });

  it("is read before the line that says more", async () => {
    await act(async () =>
      root.render(
        <Veil busy title="Certificate not valid">
          This usually sorts itself out in a few minutes.
        </Veil>,
      ),
    );
    expect(read(container.querySelector("[role=status]")!)).toBe(
      "Certificate not validThis usually sorts itself out in a few minutes.",
    );
  });

  it("has a band of light passing over it only while something is under way", async () => {
    await act(async () => root.render(<Veil busy title="Updating" />));
    const band = container.querySelector(".veil-shimmer");
    expect(band?.getAttribute("aria-hidden")).toBe("true");
    expect(band?.textContent).toBe("Updating");

    await act(async () => root.render(<Veil title="Sanctum is off" />));
    expect(container.querySelector(".veil-shimmer")).toBeNull();
  });
});
