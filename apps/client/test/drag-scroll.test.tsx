// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import { useDragScroll } from "../src/drag-scroll";

// A row that scrolls sideways follows a mouse dragging it; a short press
// still presses its tile, and a drag presses nothing where it lets go.

let root: Root;
let container: HTMLDivElement;
let pressed: Mock<() => void>;

function Row() {
  const row = useRef<HTMLDivElement>(null);
  useDragScroll(row);
  return (
    <div ref={row}>
      <button type="button" onClick={() => pressed()}>
        Lights
      </button>
    </div>
  );
}

// A row 300 px wide over 600 px of tiles, so it scrolls.
function layOut(row: HTMLElement, scrollWidth = 600) {
  Object.defineProperty(row, "clientWidth", { value: 300, configurable: true });
  Object.defineProperty(row, "scrollWidth", {
    value: scrollWidth,
    configurable: true,
  });
  row.scrollLeft = 0;
  row.setPointerCapture = vi.fn();
}

function pointer(
  target: Element,
  type: string,
  clientX: number,
  pointerType = "mouse",
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
  });
  Object.assign(event, { pointerId: 1, pointerType });
  target.dispatchEvent(event);
}

function click(target: HTMLElement) {
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  pressed = vi.fn<() => void>();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<Row />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("a row a mouse drags", () => {
  it("scrolls with the mouse and presses nothing where it lets go", () => {
    const row = container.firstElementChild as HTMLElement;
    const tile = row.querySelector("button")!;
    layOut(row);

    pointer(tile, "pointerdown", 200);
    expect(row.setPointerCapture).not.toHaveBeenCalled();
    pointer(tile, "pointermove", 150);
    expect(row.setPointerCapture).toHaveBeenCalledExactlyOnceWith(1);
    expect(row.scrollLeft).toBe(50);
    expect(row.style.cursor).toBe("grabbing");
    pointer(tile, "pointermove", 80);
    expect(row.scrollLeft).toBe(120);
    pointer(tile, "pointerup", 80);
    click(tile);

    expect(pressed).not.toHaveBeenCalled();
    expect(row.style.cursor).toBe("");
  });

  it("presses the tile when the mouse barely moves", () => {
    const row = container.firstElementChild as HTMLElement;
    const tile = row.querySelector("button")!;
    layOut(row);

    pointer(tile, "pointerdown", 200);
    pointer(tile, "pointermove", 198);
    pointer(tile, "pointerup", 198);
    click(tile);

    expect(row.scrollLeft).toBe(0);
    expect(row.setPointerCapture).not.toHaveBeenCalled();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("presses the tile from the keyboard after a drag ends without a click", () => {
    const row = container.firstElementChild as HTMLElement;
    const tile = row.querySelector("button")!;
    layOut(row);

    pointer(tile, "pointerdown", 200);
    pointer(tile, "pointermove", 150);
    pointer(tile, "pointerup", 150);
    expect(row.scrollLeft).toBe(50);
    expect(pressed).not.toHaveBeenCalled();

    tile.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));

    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("leaves touch to the browser, and a row that fits where it is", () => {
    const row = container.firstElementChild as HTMLElement;
    const tile = row.querySelector("button")!;
    layOut(row);
    pointer(tile, "pointerdown", 200, "touch");
    pointer(tile, "pointermove", 100, "touch");
    expect(row.scrollLeft).toBe(0);

    layOut(row, 300);
    pointer(tile, "pointerdown", 200);
    pointer(tile, "pointermove", 100);
    expect(row.scrollLeft).toBe(0);
  });

  it("stops following a mouse that let go outside the row", () => {
    const row = container.firstElementChild as HTMLElement;
    const tile = row.querySelector("button")!;
    layOut(row);

    pointer(tile, "pointerdown", 200);
    const back = new MouseEvent("pointermove", {
      bubbles: true,
      clientX: 100,
      buttons: 0,
    });
    Object.assign(back, { pointerId: 1, pointerType: "mouse" });
    tile.dispatchEvent(back);

    expect(row.scrollLeft).toBe(0);
  });
});
