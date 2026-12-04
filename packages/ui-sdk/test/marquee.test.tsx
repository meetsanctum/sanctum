// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeviceTile } from "../src/device-tile";
import { Marquee } from "../src/marquee";
import type { Tile } from "../src/tiles";

// A title too long for its tile scrolls, and one that fits, or any under
// Reduce motion, stays still with an ellipsis.

let root: Root;
let container: HTMLDivElement;
let resize: () => void;
let intersect: (isIntersecting: boolean) => void;
const cancel = vi.fn();
const animate = vi.fn((..._args: Parameters<Element["animate"]>) => ({
  cancel,
}));
const originalAnimate = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "animate",
);
const longTitle = "The Long Way Round, Season 2, Episode 4";

// jsdom lays nothing out: the text's width and the tile's room for it.
function laidOut(width: number, room: number) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
  return vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(room);
}

async function render(text: string) {
  await act(async () => {
    root.render(<Marquee text={text} className="text-[13px]" />);
  });
  return container.firstElementChild as HTMLElement;
}

async function enterView() {
  await act(async () => intersect(true));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(notify: () => void) {
        resize = notify;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        notify: (
          entries: Pick<IntersectionObserverEntry, "isIntersecting">[],
        ) => void,
      ) {
        intersect = (isIntersecting) => notify([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  animate.mockClear();
  cancel.mockClear();
  if (originalAnimate) {
    Object.defineProperty(Element.prototype, "animate", originalAnimate);
  } else {
    Reflect.deleteProperty(Element.prototype, "animate");
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

describe("a marquee", () => {
  it("stays still with an ellipsis where the text fits", async () => {
    laidOut(80, 120);
    const box = await render("Slow Horses");
    expect(box.className).toContain("text-ellipsis");
    expect(box.querySelectorAll("[aria-hidden]")).toHaveLength(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it("scrolls text too long for its room on to a copy a screen reader skips, resting at its start", async () => {
    laidOut(268, 120);
    const box = await render(longTitle);
    await enterView();
    expect(box.className).not.toContain("text-ellipsis");
    const copy = box.querySelector("[aria-hidden=true]");
    expect(copy?.textContent).toBe(longTitle);
    expect(animate).toHaveBeenCalledTimes(1);
    // 268 px and a 32 px gap at 30 px a second, after a 3 s rest.
    const [frames, timing] = animate.mock.calls[0]!;
    expect(timing).toEqual({ duration: 13_000, iterations: Infinity });
    expect(frames).toEqual([
      { transform: "translateX(0)" },
      { transform: "translateX(0)", offset: 3_000 / 13_000 },
      { transform: "translateX(-300px)" },
    ]);
  });

  it("scrolls a right-to-left title towards the right from its reading start", async () => {
    laidOut(268, 120);
    const box = await render("جولة طويلة حول العالم");
    expect(box.dir).toBe("auto");
    expect(box.classList.contains("text-start")).toBe(true);
    // jsdom does not resolve direction from the text in dir=auto.
    box.style.direction = "rtl";
    await enterView();
    const copy = box.querySelector<HTMLElement>("[aria-hidden=true]");
    expect(copy?.style.marginInlineStart).toBe("32px");
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { transform: "translateX(0)" },
      { transform: "translateX(0)", offset: 3_000 / 13_000 },
      { transform: "translateX(300px)" },
    ]);
  });

  it("rests at the start of a new title even when its width is unchanged", async () => {
    laidOut(268, 120);
    await render(longTitle);
    await enterView();
    await render("The Long Way Round, Season 2, Episode 5");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[1]).toEqual(animate.mock.calls[0]);
  });

  it("scrolls the same title when its tile narrows", async () => {
    const room = laidOut(268, 300);
    const box = await render(longTitle);
    expect(box.classList.contains("text-ellipsis")).toBe(true);
    room.mockReturnValue(120);
    await act(async () => resize());
    await enterView();
    expect(animate).toHaveBeenCalledTimes(1);
    expect(box.classList.contains("text-ellipsis")).toBe(false);
  });

  it("scrolls only while the title is in view", async () => {
    laidOut(268, 120);
    const box = await render(longTitle);
    await act(async () => intersect(false));
    expect(animate).not.toHaveBeenCalled();

    await enterView();
    expect(animate).toHaveBeenCalledTimes(1);

    await act(async () => intersect(false));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(box.classList.contains("text-ellipsis")).toBe(true);

    await enterView();
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it("stays still under Reduce motion and stops scrolling when it is re-enabled", async () => {
    document.documentElement.dataset.motion = "reduced";
    laidOut(268, 120);
    const box = await render(longTitle);
    expect(box.className).toContain("text-ellipsis");
    expect(box.querySelectorAll("[aria-hidden]")).toHaveLength(0);
    expect(animate).not.toHaveBeenCalled();

    await act(async () => {
      delete document.documentElement.dataset.motion;
    });
    await enterView();
    expect(box.querySelector("[aria-hidden=true]")).not.toBeNull();
    expect(animate).toHaveBeenCalledTimes(1);

    await act(async () => {
      document.documentElement.dataset.motion = "reduced";
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(box.classList.contains("text-ellipsis")).toBe(true);
    expect(box.querySelector("[aria-hidden=true]")).toBeNull();
  });

  it("keeps the ellipsis when the browser cannot animate", async () => {
    Reflect.deleteProperty(Element.prototype, "animate");
    laidOut(268, 120);
    const box = await render(longTitle);
    expect(box.classList.contains("text-ellipsis")).toBe(true);
    expect(box.querySelector("[aria-hidden=true]")).toBeNull();
  });
});

it("scrolls a media tile's title and keeps playback state in its accessible description", async () => {
  const media = {
    playing: true,
    canPlayPause: false,
    scrollStatus: true,
    playbackDescription: "Playing",
  };
  const player: Tile = {
    key: "speaker/player",
    deviceId: "speaker",
    capabilityId: "player",
    kind: "media",
    roomId: null,
    name: "Speaker",
    status: longTitle,
    on: true,
    look: "on",
    dims: false,
    disabled: false,
    media,
  };
  const show = async (tile: Tile) => {
    await act(async () => {
      root.render(
        <DeviceTile
          tile={tile}
          onToggle={vi.fn()}
          onDim={vi.fn()}
          onOpen={vi.fn()}
        />,
      );
    });
    return container.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]',
    )!;
  };
  laidOut(268, 120);
  const button = await show(player);
  await enterView();
  expect(animate).toHaveBeenCalledTimes(1);
  expect(button.getAttribute("aria-label")).toBe(`Speaker, ${longTitle}`);
  const description = () =>
    document.getElementById(button.getAttribute("aria-describedby") ?? "");
  expect(description()?.textContent).toBe("Playing");
  expect(description()?.hidden).toBe(true);
  expect(
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="Pause Speaker"]',
    )?.disabled,
  ).toBe(true);

  await show({
    ...player,
    on: false,
    look: "off",
    media: { ...media, playing: false, playbackDescription: "Paused" },
  });
  expect(button.getAttribute("aria-label")).toBe(`Speaker, ${longTitle}`);
  expect(description()?.textContent).toBe("Paused");

  await show({
    ...player,
    status: "Not responding",
    media: { playing: false, canPlayPause: false },
  });
  expect(button.querySelector(".truncate:last-child")?.textContent).toBe(
    "Not responding",
  );
  expect(button.getAttribute("aria-describedby")).toBeNull();
  expect(animate).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledTimes(1);
});
