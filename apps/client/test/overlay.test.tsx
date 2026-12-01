// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SwipePages } from "@meetsanctum/ui-sdk";
import { WeekColumnsChart } from "@meetsanctum/ui-sdk/charts";
import { Sun } from "lucide-react";

import { Overlay } from "../src/overlay";
import { finishFade, withFade } from "./overlay-fade";
import { layOutOverlay } from "./overlay-layout";

// How long an overlay says it covers the window, which keeps the macOS
// traffic lights hidden (src/sidebar-state.ts).

let root: Root;
let container: HTMLDivElement;
const onCovering = vi.fn<(covering: boolean) => void>();

const show = (open: boolean) =>
  act(async () => {
    root.render(
      <Overlay
        container={container}
        open={open}
        onClose={() => {}}
        onCovering={onCovering}
        title="Office light"
      >
        A page
      </Overlay>,
    );
  });

const dialog = () => container.querySelector('[role="dialog"]');

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onCovering.mockClear();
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

it("uses the shared frosted blur that turns off under Reduce effects", async () => {
  await show(true);

  const classes = [...dialog()!.classList];
  expect(classes).toContain("frosted");
  expect(classes.some((name) => name.includes("backdrop-blur"))).toBe(false);
});

it("disables both dialog fades under Reduce effects", async () => {
  await show(true);

  expect([...dialog()!.classList]).toEqual(
    expect.arrayContaining([
      "reduce-effects:data-open:animate-none",
      "reduce-effects:data-closed:animate-none",
    ]),
  );
});

describe("what an overlay says about covering the window", () => {
  it("says nothing while it is closed", async () => {
    await show(false);

    expect(onCovering).not.toHaveBeenCalled();
  });

  it("says it covers the window as it opens, and has gone as it closes", async () => {
    await show(true);
    expect(onCovering.mock.calls).toEqual([[true]]);

    await show(false);
    expect(onCovering.mock.calls).toEqual([[true], [false]]);
  });

  it("still covers the window until its fade out has ended", async () => {
    withFade();
    await show(true);
    await show(false);
    expect(dialog()).not.toBeNull();
    expect(onCovering.mock.calls).toEqual([[true]]);

    await finishFade(dialog()!);

    expect(dialog()).toBeNull();
    expect(onCovering.mock.calls).toEqual([[true], [false]]);
  });

  it("says it has gone if it goes away while open", async () => {
    await show(true);

    await act(async () => root.render(null));

    expect(onCovering.mock.calls).toEqual([[true], [false]]);
  });
});

// What the frame's backing goes by (src/shell-frame.css): its container says
// it is covered while the overlay is open, and not once it starts to fade,
// so the two fade together.
describe("what the frame's backing under the glass goes by", () => {
  it("marks its container covered while open, and not once it starts to fade", async () => {
    withFade();
    await show(true);
    expect(dialog()!.parentElement).toBe(container);
    expect(container.hasAttribute("data-covered")).toBe(true);

    await show(false);

    expect(dialog()).not.toBeNull();
    expect(container.hasAttribute("data-covered")).toBe(false);
  });
});

describe("a container two overlays cover", () => {
  it("stays covered until the last of them closes", async () => {
    const both = (first: boolean, second: boolean) =>
      act(async () => {
        root.render(
          <>
            {[first, second].map((open, index) => (
              <Overlay
                key={index}
                container={container}
                open={open}
                onClose={() => {}}
                onCovering={() => {}}
                title={`Overlay ${index}`}
              >
                A page
              </Overlay>
            ))}
          </>,
        );
      });

    await both(true, true);
    expect(container.hasAttribute("data-covered")).toBe(true);
    expect(container.hasAttribute("data-holds-pointer")).toBe(true);
    await both(false, true);
    expect(container.hasAttribute("data-covered")).toBe(true);
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(container.hasAttribute("data-holds-pointer")).toBe(true);
    await both(false, false);
    expect(container.hasAttribute("data-covered")).toBe(false);
    expect(container.hasAttribute("data-holds-pointer")).toBe(false);
  });
});

// Radix turns pointer events off on <body> while the dialog is open, which
// every element inherits; the container keeps its own from before that until
// after it ends, so nothing behind the veil is styled again
// (src/shell-frame.css).
describe("pointer events behind the veil", () => {
  it("holds its container's before Radix turns them off, and until after it turns them back on", async () => {
    withFade();
    const seen: string[] = [];
    const note = (records: MutationRecord[]) => {
      // What each change made of it, from what it was before.
      for (const record of records) {
        seen.push(
          record.target === document.body
            ? `body ${record.oldValue?.includes("pointer-events: none") ? "auto" : "none"}`
            : `container ${record.oldValue === null ? "holds" : "lets go"}`,
        );
      }
    };
    const watch = new MutationObserver(note);
    watch.observe(document.body, {
      attributeFilter: ["style"],
      attributeOldValue: true,
    });
    watch.observe(container, {
      attributeFilter: ["data-holds-pointer"],
      attributeOldValue: true,
    });

    await show(true);
    expect(container.hasAttribute("data-holds-pointer")).toBe(true);
    expect(document.body.style.pointerEvents).toBe("none");

    await show(false);
    expect(document.body.style.pointerEvents).toBe("");
    expect(container.hasAttribute("data-holds-pointer")).toBe(true);

    await finishFade(dialog()!);
    expect(container.hasAttribute("data-holds-pointer")).toBe(false);

    note(watch.takeRecords());
    watch.disconnect();
    expect(seen.filter((each, index) => each !== seen[index - 1])).toEqual([
      "container holds",
      "body none",
      "body auto",
      "container lets go",
    ]);
  });
});

it("leaves the first Escape to a pinned chart and closes on the next", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const onClose = vi.fn();
  const day = 24 * 60 * 60_000;
  const now = Date.parse("2026-11-18T15:30:00Z");
  await act(async () => {
    root.render(
      <Overlay
        container={container}
        open
        onClose={onClose}
        onCovering={onCovering}
        title="Office door"
      >
        <WeekColumnsChart
          days={[2, 1, 0].map((back) => ({
            start: now - back * day,
            value: 3,
          }))}
          now={now}
          scale="counts"
          label="How often it opened each day"
          text={(each) => `${each.value} times`}
          spoken={(each) => `opened ${each.value} times`}
          width={340}
        />
      </Overlay>,
    );
  });
  const chart = container.querySelector<HTMLElement>('[role="group"]')!;
  const escape = () =>
    act(async () => {
      chart.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  await act(async () => {
    chart.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 50, detail: 1 }),
    );
  });
  expect(chart.hasAttribute("data-pinned")).toBe(true);

  await escape();
  expect(chart.hasAttribute("data-pinned")).toBe(false);
  expect(onClose).not.toHaveBeenCalled();

  await escape();
  expect(onClose).toHaveBeenCalledOnce();
});

describe("where a click on the glass closes it", () => {
  const onClose = vi.fn();
  // A narrow page, as a remote's 96 px volume rocker with its 16 px round
  // it, in the middle of a window 1352 px wide: from 612 to 740.
  const showPages = async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    onClose.mockClear();
    await act(async () => {
      root.render(
        <Overlay
          container={container}
          open
          onClose={onClose}
          onCovering={onCovering}
          title="Living Room Apple TV"
        >
          <SwipePages
            label="Living Room Apple TV"
            pages={["Remote", "History"].map((label) => ({
              id: label.toLowerCase(),
              label,
              icon: Sun,
              content: <button type="button">{label}</button>,
            }))}
          />
        </Overlay>,
      );
    });
  };
  const glass = () =>
    container.querySelector<HTMLElement>("[data-slot=overlay-glass]")!;
  const clickAt = (on: Element, x: number, from = x) =>
    act(async () => {
      const at = { bubbles: true, clientX: x };
      on.dispatchEvent(new MouseEvent("pointerdown", { ...at, clientX: from }));
      on.dispatchEvent(new MouseEvent("pointerup", at));
      on.dispatchEvent(new MouseEvent("click", at));
    });
  const openHistory = () =>
    act(async () => {
      container
        .querySelector<HTMLElement>('[role=tab][aria-label="History"]')!
        .click();
    });

  it("keeps it open within 96 px either side of the page's content", async () => {
    layOutOverlay();
    await showPages();
    await clickAt(glass(), 612 - 96);
    await clickAt(glass(), 740 + 96);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes it further to either side", async () => {
    layOutOverlay();
    await showPages();
    await clickAt(glass(), 612 - 97);
    await clickAt(glass(), 740 + 97);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps it open when a press starts inside the column and ends beside it", async () => {
    layOutOverlay();
    await showPages();
    await clickAt(glass(), 515, 517);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps it open anywhere along the row of tabs", async () => {
    layOutOverlay();
    await showPages();
    const row = container.querySelector("[role=tablist]")!.parentElement!;
    await clickAt(row, 8);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("uses the new page's width after switching tabs", async () => {
    layOutOverlay({
      content: (element) => (element.textContent === "History" ? 384 : 128),
    });
    await showPages();
    await clickAt(glass(), 450);
    expect(onClose).toHaveBeenCalledOnce();

    onClose.mockClear();
    await openHistory();
    await clickAt(glass(), 450);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the center protected while the new page slides in", async () => {
    layOutOverlay({ slide: 200 });
    await showPages();
    await openHistory();
    await clickAt(glass(), 676);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("still closes from the side while the new page slides in", async () => {
    layOutOverlay({ slide: 600 });
    await showPages();
    await openHistory();
    await clickAt(glass(), 100);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    { width: 415, closes: 0 },
    { width: 416, closes: 2 },
  ])(
    "closes $closes times on a $width px overlay at the 48 px cutoff",
    async ({ width, closes }) => {
      layOutOverlay({ glass: width });
      await showPages();
      await clickAt(glass(), 8);
      await clickAt(glass(), width - 8);
      expect(onClose).toHaveBeenCalledTimes(closes);
    },
  );

  it("leaves closing to Done and Escape where the sides would be too narrow", async () => {
    // A phone's window, with a switch's 144 px button.
    layOutOverlay({ glass: 375, content: 144 });
    await showPages();
    await clickAt(glass(), 4);
    await clickAt(glass(), 371);
    expect(onClose).not.toHaveBeenCalled();
  });
});
