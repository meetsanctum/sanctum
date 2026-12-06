// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "postcss";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeviceTile } from "../src/device-tile";
import { TileArtworkProvider } from "../src/media-round";
import type { Tile } from "../src/tiles";

let root: Root;
let container: HTMLDivElement;
const onToggle = vi.fn();
const onDim = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  onToggle.mockReset();
  onDim.mockReset();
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

describe("a media player's tile", () => {
  const player: Tile = {
    key: "tv/player",
    deviceId: "tv",
    capabilityId: "player",
    kind: "media",
    roomId: null,
    name: "Living Room TV",
    status: "",
    on: false,
    look: "off",
    dims: false,
    disabled: false,
    media: {
      playing: false,
      showsPicture: false,
      type: "tv",
      playbackDescription: "Off",
    },
  };
  const playing: Tile = {
    ...player,
    status: "The Long Coast",
    on: true,
    media: {
      playing: true,
      showsPicture: true,
      artwork: "picture-a",
      type: "tv",
      scrollStatus: true,
      playbackDescription: "Playing",
    },
  };
  const paused: Tile = {
    ...playing,
    on: false,
    media: {
      ...playing.media!,
      playing: false,
      playbackDescription: "Paused",
    },
  };
  // The shell's pictures, by the key a player's state names them with.
  const Artwork = (props: { artwork: string | undefined }) => (
    <i data-artwork={props.artwork ?? "none"} />
  );
  const onOpen = vi.fn();
  const show = async (tile: Tile, opens = true) => {
    await act(async () => {
      root.render(
        <TileArtworkProvider artwork={Artwork}>
          <DeviceTile
            tile={tile}
            onToggle={onToggle}
            onDim={onDim}
            onOpen={opens ? onOpen : undefined}
          />
        </TileArtworkProvider>,
      );
    });
  };
  const round = () => container.querySelector<HTMLElement>(".media-round")!;
  const text = () => container.querySelector<HTMLElement>(".media-text")!;
  const picture = () =>
    container.querySelector<HTMLElement>("[data-artwork]")?.dataset.artwork;

  afterEach(() => {
    onOpen.mockClear();
  });

  it("opens its detail from anywhere and plays or pauses nothing", async () => {
    await show(playing);
    const buttons = container.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute("aria-label")).toBe(
      "Living Room TV, The Long Coast",
    );
    await act(async () => buttons[0]!.click());
    expect(onOpen).toHaveBeenCalledWith(playing);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("is shown but not pressed where nothing opens a detail", async () => {
    await show(playing, false);
    const button = container.querySelector("button")!;
    expect(button.disabled).toBe(true);
    await act(async () => button.click());
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("shows what the device is, and its name alone, while nothing plays", async () => {
    await show(player);
    expect(round().hasAttribute("data-showing")).toBe(false);
    expect(round().querySelector(".media-round-icon svg")).not.toBeNull();
    expect(text().hasAttribute("data-lined")).toBe(false);
    // The empty line keeps its place, hidden, so the name can rise to
    // make room for what plays.
    const line = text().querySelector(".media-line")!;
    expect(line.getAttribute("aria-hidden")).toBe("true");
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Living Room TV");
    expect(
      document.getElementById(button.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Off");
  });

  it("leaves the idle icon transparent and keeps the artwork's fill", () => {
    const theme = parse(
      readFileSync(join(import.meta.dirname, "../src/theme.css"), "utf8"),
    );
    const iconBackgrounds: string[] = [];
    const pictureBackgrounds: string[] = [];
    theme.walkRules((rule) => {
      rule.walkDecls(/^background(?:-|$)/, ({ value }) => {
        if (rule.selectors.includes(".media-round-icon"))
          iconBackgrounds.push(value);
        if (rule.selectors.includes(".media-round-picture"))
          pictureBackgrounds.push(value);
      });
    });
    expect(iconBackgrounds).toEqual([]);
    expect(pictureBackgrounds).toEqual(["var(--tile-chip)"]);
  });

  it("shows the picture of what plays, with moving bars, and what plays under its name", async () => {
    await show(playing);
    expect(round().hasAttribute("data-showing")).toBe(true);
    expect(round().hasAttribute("data-playing")).toBe(true);
    expect(picture()).toBe("picture-a");
    expect(
      round().querySelector(".playing-bars")?.hasAttribute("data-still"),
    ).toBe(false);
    expect(text().hasAttribute("data-lined")).toBe(true);
    expect(text().querySelector(".media-line")?.textContent).toBe(
      "The Long Coast",
    );
  });

  it("keeps the picture still while it is paused", async () => {
    await show(paused);
    expect(round().hasAttribute("data-showing")).toBe(true);
    expect(round().hasAttribute("data-playing")).toBe(false);
    expect(
      round().querySelector(".playing-bars")?.hasAttribute("data-still"),
    ).toBe(true);
    expect(text().hasAttribute("data-lined")).toBe(true);
  });

  it("brings the bars in once the round has become the picture, and at once after a pause", async () => {
    await show(player);
    await show(playing);
    expect(round().hasAttribute("data-showing")).toBe(true);
    expect(round().hasAttribute("data-playing")).toBe(false);
    expect(round().style.getPropertyValue("--media-shape-duration")).toBe(
      "1400ms",
    );
    await act(async () => vi.advanceTimersByTime(1_399));
    expect(round().hasAttribute("data-playing")).toBe(false);
    await act(async () => vi.advanceTimersByTime(1));
    expect(round().hasAttribute("data-playing")).toBe(true);
    await show(paused);
    expect(round().hasAttribute("data-playing")).toBe(false);
    await show(playing);
    expect(round().hasAttribute("data-playing")).toBe(true);
  });

  it("keeps the picture and the line's words while they fade out", async () => {
    await show(playing);
    await show(player);
    expect(round().hasAttribute("data-showing")).toBe(false);
    expect(picture()).toBe("picture-a");
    expect(text().hasAttribute("data-lined")).toBe(false);
    expect(text().querySelector(".media-line")?.textContent).toBe(
      "The Long Coast",
    );
    await act(async () => vi.advanceTimersByTime(1_399));
    expect(picture()).toBe("picture-a");
    await act(async () => vi.advanceTimersByTime(1));
    expect(
      round().querySelector(".media-round-picture")?.childElementCount,
    ).toBe(0);
  });

  it("keeps the new picture when playback resumes during the fade", async () => {
    await show(playing);
    await show(player);
    await act(async () => vi.advanceTimersByTime(700));
    await show({
      ...playing,
      media: { ...playing.media!, artwork: "picture-b" },
    });
    await act(async () => vi.advanceTimersByTime(1_400));
    expect(round().hasAttribute("data-showing")).toBe(true);
    expect(picture()).toBe("picture-b");
  });

  it("keeps its line for what is wrong", async () => {
    await show({ ...player, status: "Not responding" });
    expect(round().hasAttribute("data-showing")).toBe(false);
    expect(text().hasAttribute("data-lined")).toBe(true);
    expect(text().querySelector(".media-line")?.textContent).toBe(
      "Not responding",
    );
  });

  it("shows a speaker's icon for a speaker", async () => {
    await show({ ...player, media: { ...player.media!, type: "speaker" } });
    expect(
      round().querySelector(".media-round-icon svg")?.getAttribute("class"),
    ).toContain("lucide-speaker");
  });
});
