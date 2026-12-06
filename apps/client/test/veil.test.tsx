// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Veil } from "../src/veil";

// The veil's title fills the width between its margins on one line, no
// taller than half the screen. jsdom lays nothing out, so each line of text
// here is five times its font size wide, and the room for it is the width
// the test gives.

let root: Root;
let container: HTMLDivElement;
let room: number;

beforeEach(() => {
  room = 1152;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return parseFloat(this.style.fontSize) * 5 || 0;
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
  container.querySelector<HTMLParagraphElement>("[role=status] p")!;

describe("the veil's title", () => {
  it("fills the width on one line, and again when the window changes size", async () => {
    vi.stubGlobal("innerHeight", 730);
    await act(async () => root.render(<Veil busy title="Reconnecting" />));
    expect(title().style.fontSize).toBe(`${(100 * 1152) / 500}px`);

    room = 320;
    await act(async () => window.dispatchEvent(new Event("resize")));
    expect(title().style.fontSize).toBe(`${(100 * 320) / 500}px`);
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
        <Veil busy title="Updating">
          This screen comes back by itself.
        </Veil>,
      ),
    );
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "UpdatingThis screen comes back by itself.",
    );
  });
});
