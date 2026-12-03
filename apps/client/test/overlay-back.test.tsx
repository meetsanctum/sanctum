// @vitest-environment jsdom
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fitBack, Overlay } from "../src/overlay";

// An overlay's Back gives way to its title: named for its page where the
// title fits whole and centred beside it, then "Back", then its chevron
// alone, measured from the header's width rather than a breakpoint.

describe("how Back shows for the room the header has", () => {
  const widths = {
    gap: 12,
    title: 160,
    done: 72,
    back: { page: 165, back: 95 },
  };

  it("names its page where the title fits centred beside it", () => {
    // 160 + 2 × 12 + 2 × 165
    expect(fitBack({ ...widths, room: 514 })).toBe("page");
  });

  it("says Back where the page's name leaves too little", () => {
    expect(fitBack({ ...widths, room: 513 })).toBe("back");
    // 160 + 2 × 12 + 2 × 95
    expect(fitBack({ ...widths, room: 374 })).toBe("back");
  });

  it("shows its chevron alone where Back's word leaves too little", () => {
    expect(fitBack({ ...widths, room: 373 })).toBe("chevron");
    expect(fitBack({ ...widths, room: 100 })).toBe("chevron");
  });

  it("goes by the wider of Back and Done, since both sides are as wide", () => {
    const wideDone = { ...widths, done: 170 };
    // 160 + 2 × 12 + 2 × 170: Back's words would not make it any narrower.
    expect(fitBack({ ...wideDone, room: 524 })).toBe("page");
    expect(fitBack({ ...wideDone, room: 523 })).toBe("chevron");
  });
});

let root: Root;
let container: HTMLDivElement;
const observers = new Map<Element, () => void>();
let room = 1052;

// What a window lays out for "Devices found" and its Back in English. jsdom
// lays out no padding or gap, so room is the header's whole width.
const measured: Record<string, number> = {
  title: 136,
  done: 66,
  "back-page": 131,
  "back-word": 80,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  observers.clear();
  room = 1052;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {}
      observe(element: Element) {
        observers.set(element, this.callback);
      }
      disconnect() {
        for (const [element, callback] of observers) {
          if (callback === this.callback) observers.delete(element);
        }
      }
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const width = measured[this.getAttribute("data-measure") ?? ""] ?? 0;
      return { width } as DOMRect;
    },
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(
    function (this: Element) {
      return this.tagName === "HEADER" ? room : 0;
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const onBack = vi.fn();
const show = (
  language: "en" | "de" = "en",
  portal: HTMLElement | null = container,
) =>
  act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <Overlay
          container={portal}
          open
          onClose={() => {}}
          onCovering={() => {}}
          title="Devices found"
          back={{ to: "Add devices", onBack }}
        >
          A page
        </Overlay>
      </LanguageProvider>,
    );
  });

const header = () =>
  document.querySelector<HTMLElement>("[role=dialog] header")!;
const back = () =>
  header().querySelector<HTMLButtonElement>("div:first-child button")!;

const resize = (width: number) =>
  act(async () => {
    room = width;
    observers.get(header())?.();
  });

describe("an overlay's Back", () => {
  it("is named for its page where the header has room", async () => {
    await show();

    expect(back().textContent).toBe("Add devices");
    expect(back().getAttribute("aria-label")).toBe("Back to Add devices");
  });

  it("says Back, then shows its chevron alone, as the header narrows", async () => {
    await show();
    const button = back();

    // 136 + 2 × 131 = 398
    await resize(397);
    expect(back().textContent).toBe("Back");
    // 136 + 2 × 80 = 296
    await resize(295);
    expect(back().textContent).toBe("");
    expect(back().querySelector("svg")).not.toBeNull();
    // The same button, so focus on it stays, and still named for its page.
    expect(back()).toBe(button);
    expect(back().getAttribute("aria-label")).toBe("Back to Add devices");

    await resize(1052);
    expect(back().textContent).toBe("Add devices");
  });

  it("fits Back when an open overlay mounts into the document body", async () => {
    room = 397;
    await show("en", null);

    expect(container.contains(header())).toBe(false);
    expect(back().textContent).toBe("Back");
    await resize(1052);
    expect(back().textContent).toBe("Add devices");
  });

  it("allows for the header's padding and column gaps", async () => {
    await show();
    header().style.paddingInlineStart = "24px";
    header().style.paddingInlineEnd = "24px";
    header().style.columnGap = "12px";

    // The full label needs 422 px with gaps, and padding leaves 402 px.
    await resize(450);
    expect(back().textContent).toBe("Back");
  });

  it("says Zurück in German, still named for its page", async () => {
    await show("de");
    await resize(397);

    expect(back().textContent).toBe("Zurück");
    expect(back().getAttribute("aria-label")).toBe("Zurück zu „Add devices“");
  });

  it("goes back when pressed, in every way it shows", async () => {
    onBack.mockClear();
    await show();
    await act(async () => back().click());
    await resize(295);
    await act(async () => back().click());

    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("keeps its measuring copies out of reach of keyboards and screen readers", async () => {
    await show();

    const copies = container.querySelector("header [aria-hidden=true][inert]")!;
    expect(copies.querySelectorAll("[data-measure]")).toHaveLength(3);
    expect(
      container.querySelectorAll("header button[aria-label]"),
    ).toHaveLength(1);
  });
});
