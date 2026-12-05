// @vitest-environment jsdom
import type { DeviceInfo, MediaCommand } from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Media } from "../src/media";
import { MediaPlaying, MediaRemote } from "../src/media-detail";
import { mediaPlayer } from "./place-pages-fixtures";

// A media player's pages in its detail: Playing with what plays, its
// buttons and its volume, dimmed and empty while off; and a TV's Remote
// with its power alone.

const show = {
  title: "The Long Way Round",
  series: "The Long Way Round",
  season: 2,
  episode: 4,
  duration: 2700,
  position: 1032,
};

let container: HTMLDivElement;
let root: Root;
let sent: MediaCommand[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sent = [];
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Page = typeof MediaPlaying;

async function render(
  Page: Page,
  device: DeviceInfo,
  disabled = false,
  artwork?: string,
) {
  await act(async () => {
    root.render(
      <Page
        name={device.name}
        device={device}
        capability={device.capabilities[0] as Media}
        disabled={disabled}
        artwork={artwork ?? null}
        isArtworkMissing={false}
        onArtworkError={() => {}}
        onCommand={(command) => sent.push(command)}
      />,
    );
  });
}

const button = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

const seekBar = () =>
  container.querySelector<HTMLInputElement>('input[aria-label^="Where "]');

const volumeBar = (name: string) =>
  container.querySelector<HTMLInputElement>(
    `input[aria-label="${name} volume"]`,
  );

const pointer = (type: string, clientX = 0) =>
  new PointerEvent(type, {
    bubbles: true,
    pointerId: 1,
    isPrimary: true,
    clientX,
  });

function changeRange(slider: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(slider, value);
  slider.dispatchEvent(new Event("input", { bubbles: true }));
}

async function press(label: string) {
  await act(async () => button(label)!.click());
}

describe("Playing", () => {
  it("sizes each replacement image independently", async () => {
    const device = mediaPlayer("box", "Living Room TV", "office", {
      on: true,
      activity: "paused",
      media: show,
    });
    const image = () => container.querySelector("img");
    await render(MediaPlaying, device, false, "blob:portrait");
    const portrait = image()!;
    Object.defineProperties(portrait, {
      naturalWidth: { value: 100 },
      naturalHeight: { value: 200 },
    });
    await act(async () => portrait.dispatchEvent(new Event("load")));
    // Playing holds the shape, which sizes the picture's row as well as
    // the picture.
    const shape = (element: HTMLElement) =>
      Number(
        element
          .closest<HTMLElement>('[style*="--artwork-shape"]')!
          .style.getPropertyValue("--artwork-shape"),
      );
    expect(shape(portrait)).toBe(0.5);
    expect(portrait.style.aspectRatio).toBe("0.5 / 1");

    await render(MediaPlaying, device, false, "blob:replacement");
    expect(shape(image()!)).toBeCloseTo(16 / 9);
  });

  it("uses responsive sizes for Playing's transport buttons", async () => {
    const device = mediaPlayer("box", "Living Room TV", "office", {
      on: true,
      activity: "paused",
      media: show,
    });
    await render(MediaPlaying, device);
    const next = button("Next")!;
    const play = button("Play Living Room TV")!;
    expect(next.closest(".\\@container")).not.toBeNull();
    // Their icons alone, with no circle around them.
    expect(next.getAttribute("data-variant")).toBe("bare");
    expect(play.getAttribute("data-variant")).toBe("bare");
    expect(next.classList).toContain("size-12");
    expect(next.getAttribute("data-size")).toBe("playback-skip");
    expect(next.classList).toContain("@min-[480px]:size-16");
    expect(play.classList).toContain("size-18");
    expect(play.getAttribute("data-size")).toBe("playback-toggle");
    expect(play.classList).toContain("@min-[480px]:size-24");
  });

  it("uses the stacked and wide landscape grids for Playing", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", { activity: "paused" }),
    );
    const grid = button("Next")!.closest(".\\@container")!.firstElementChild!;
    expect(grid.classList).toContain("grid-cols-1");
    expect(grid.classList).toContain(
      "[--art:calc(100vw/var(--artwork-shape))]",
    );
    expect(grid.classList).toContain(
      "min-[720px]:landscape:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
    );
  });

  it("centres what plays when stacked, and starts it with the bar side by side", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "paused",
        media: show,
      }),
    );
    const heading = [...container.querySelectorAll("p")].find(
      (each) => each.textContent === show.title,
    )!.parentElement!;
    expect(heading.classList).toContain("text-center");
    expect(heading.classList).toContain("min-[720px]:landscape:text-start");
  });

  it("shows what plays, where it is, and pauses it", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "paused",
        app: { id: "tv.example", name: "TV" },
        media: show,
      }),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("The Long Way Round");
    expect(text).toContain("Season 2, Episode 4 · TV");
    expect(text).toContain("17:12");
    expect(text).toContain("−27:48");

    await press("Play Living Room TV");
    await press("Next");
    await press("Previous");
    expect(sent).toEqual([
      { activity: "playing" },
      { playback: "next" },
      { playback: "previous" },
    ]);
  });

  it("plays or pauses with Space, but not from a field or a button", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "playing",
        media: show,
      }),
    );
    const space = (on: EventTarget) =>
      act(async () => {
        on.dispatchEvent(
          new KeyboardEvent("keydown", { key: " ", bubbles: true }),
        );
      });
    await space(document.body);
    // A button pressed with Space presses only itself.
    await space(button("Next")!);
    container.setAttribute("inert", "");
    await space(document.body);
    expect(sent).toEqual([{ activity: "paused" }]);
  });

  it("sends a seek only for a range edit or a completed drag", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "paused",
        media: show,
      }),
    );
    const slider = seekBar()!;
    const rail = slider.parentElement!;
    rail.getBoundingClientRect = () => new DOMRect(0, 0, 2700, 24);
    await act(async () => {
      slider.dispatchEvent(
        new KeyboardEvent("keyup", { key: "Tab", bubbles: true }),
      );
    });
    expect(sent).toEqual([]);
    await act(async () => changeRange(slider, "1033"));
    expect(sent).toEqual([{ position: 1033 }]);
    await act(async () => {
      rail.dispatchEvent(pointer("pointerdown", 1033));
      rail.dispatchEvent(pointer("pointermove", 1500));
    });
    expect(slider.value).toBe("1500");
    expect(sent).toHaveLength(1);
    await act(async () => rail.dispatchEvent(pointer("pointercancel")));
    expect(sent).toHaveLength(1);

    await act(async () => rail.dispatchEvent(pointer("pointerdown", 1033)));
    await act(async () => rail.dispatchEvent(pointer("pointerup", 1800)));
    expect(sent).toEqual([{ position: 1033 }, { position: 1800 }]);
  });

  it("shows elapsed time for a stream without a duration", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "playing",
        media: { title: "The News", position: 65 },
      }),
    );
    expect(container.textContent).toContain("1:05");
    expect(seekBar()).toBeNull();
  });

  it("says Live under the bar for a live stream, in place of the times", async () => {
    const media = { title: "Good By Now", artist: "Thelma & James" };
    await render(
      MediaPlaying,
      mediaPlayer("speaker", "Office Speaker", "office", {
        activity: "playing",
        media: { ...media, live: true },
      }),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Live");
    expect(text).not.toContain("–:––");
    expect(seekBar()).toBeNull();

    await render(
      MediaPlaying,
      mediaPlayer("speaker", "Office Speaker", "office", {
        activity: "playing",
        media,
      }),
    );
    expect(container.textContent).not.toContain("Live");
    expect(container.textContent?.match(/–:––/g)).toHaveLength(2);
  });

  it("uses the reported playback state for the timer while a pause is pending", async () => {
    vi.useFakeTimers();
    const device = mediaPlayer("box", "Living Room TV", "office", {
      on: true,
      activity: "playing",
      media: {
        ...show,
        positionAt: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    const capability = device.capabilities[0] as Media;
    capability.sync = "pending";
    capability.state = { ...capability.state!, activity: "paused" };
    await render(MediaPlaying, device);
    expect(container.textContent).toContain("18:12");
    expect(button("Play Living Room TV")).not.toBeNull();
  });

  it("ignores stale programme metadata when playback is idle", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "idle",
        media: show,
      }),
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).not.toContain(show.title);
    expect(button("Next")!.disabled).toBe(true);
    expect(seekBar()).toBeNull();
  });

  it("lays its picture edge to edge in the overlay's backdrop", async () => {
    const glass = document.createElement("div");
    glass.className = "veil-glass";
    const backdrop = document.createElement("div");
    backdrop.dataset.slot = "overlay-backdrop";
    glass.append(backdrop);
    container.append(glass);
    const inside = document.createElement("div");
    glass.append(inside);
    const pageRoot = createRoot(inside);
    const device = mediaPlayer("box", "Living Room TV", "office", {
      on: true,
      activity: "playing",
      media: show,
    });
    await act(async () => {
      pageRoot.render(
        <MediaPlaying
          name={device.name}
          device={device}
          capability={device.capabilities[0] as Media}
          disabled={false}
          artwork="blob:picture"
          isArtworkMissing={false}
          onArtworkError={() => {}}
          onCommand={() => {}}
          veil={{ kind: "colour", value: "oklch(0.5 0.1 200)" }}
        />,
      );
    });
    const behind = backdrop.querySelector("img")!;
    expect(behind.getAttribute("src")).toBe("blob:picture");
    expect(behind.classList).toContain("w-full");
    expect(behind.classList).not.toContain("rounded-xl");
    expect(behind.parentElement!.classList).toContain(
      "min-[720px]:landscape:hidden",
    );
    // Side by side, the picture in its own column, rounded.
    const column = inside.querySelector("img")!;
    expect(column.classList).toContain("rounded-xl");
    expect(
      inside
        .querySelector<HTMLElement>("[style*='--veil']")!
        .style.getPropertyValue("--veil"),
    ).toBe("color-mix(in oklab, oklch(0.5 0.1 200) 45%, var(--carbon))");
    await act(async () => pageRoot.unmount());
  });

  it("draws the empty picture, with no words, in the frame a picture of that shape gets", async () => {
    const frame = () =>
      container.querySelector<HTMLElement>(
        'div[aria-hidden="true"][style*="aspect-ratio"]',
      )?.style.aspectRatio;
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "idle",
      }),
    );
    expect(frame()).toBe(`${16 / 9} / 1`);
    await render(
      MediaPlaying,
      mediaPlayer(
        "speaker",
        "Office Speaker",
        "office",
        { activity: "idle" },
        { power: false },
        "smart-speaker",
      ),
    );
    expect(frame()).toBe("1 / 1");
    expect(container.textContent).not.toContain("Nothing playing");
  });

  it("keeps its shape while off, dimmed and empty, with nothing to press", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: false,
        activity: "idle",
        media: show,
      }),
    );
    const text = container.textContent ?? "";
    expect(container.querySelector("img")).toBeNull();
    expect(text).not.toContain("The Long Way Round");
    expect(text).toContain("–:––");
    expect(button("Play Living Room TV")!.disabled).toBe(true);
    for (const label of [
      "Previous",
      "Next",
      "Turn the volume up",
      "Turn the volume down",
    ]) {
      expect(button(label)!.disabled).toBe(true);
    }
    // Power is on Remote, never here.
    expect(button("Turn on Living Room TV")).toBeNull();
  });

  it.each([
    { skips: [], previous: false, next: false },
    { skips: ["previous"], previous: true, next: false },
    { skips: ["next"], previous: false, next: true },
  ] as const)(
    "keeps Pause centered with these skips: $skips",
    async ({ skips, previous, next }) => {
      await render(
        MediaPlaying,
        mediaPlayer("tv", "Living Room TV", "office", {
          on: true,
          activity: "playing",
          app: { id: "com.netflix.Netflix", name: "Netflix" },
          media: { ...show, duration: undefined, position: undefined },
          takes: ["play", "pause", "seek", ...skips],
        }),
      );
      const pause = button("Pause Living Room TV")!;
      expect(pause.disabled).toBe(false);
      expect(pause.hasAttribute("aria-describedby")).toBe(false);
      const before = pause.previousElementSibling!;
      const after = pause.nextElementSibling!;
      expect(before.classList).toContain("flex-1");
      expect(after.classList).toContain("flex-1");
      expect(button("Previous")?.parentElement ?? null).toBe(
        previous ? before : null,
      );
      expect(button("Next")?.parentElement ?? null).toBe(next ? after : null);
    },
  );

  it("dims play or pause and the seek where the app playing doesn't take them", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("tv", "Living Room TV", "office", {
        on: true,
        activity: "playing",
        media: show,
        takes: ["next", "previous"],
      }),
    );
    const pause = button("Pause Living Room TV")!;
    expect(pause.disabled).toBe(true);
    expect(
      container.querySelector(
        `#${CSS.escape(pause.getAttribute("aria-describedby") ?? "")}`,
      )?.textContent,
    ).toBe("Living Room TV doesn't take this now.");
    for (const label of ["Previous", "Next"]) {
      expect(button(label)!.disabled).toBe(false);
    }
    expect(seekBar()).toBeNull();

    await render(
      MediaPlaying,
      mediaPlayer("tv", "Living Room TV", "office", {
        on: true,
        activity: "playing",
        media: show,
        takes: ["next", "previous", "seek"],
      }),
    );
    const slider = seekBar()!;
    expect(slider).not.toBeNull();
    await act(async () => changeRange(slider, "1033"));
    expect(sent).toEqual([{ position: 1033 }]);
  });

  it("disables Play and its Space shortcut when the paused app refuses Play", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("tv", "Living Room TV", "office", {
        on: true,
        activity: "paused",
        media: show,
        takes: ["pause"],
      }),
    );

    expect(button("Play Living Room TV")!.disabled).toBe(true);
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true }),
      );
    });
    expect(sent).toEqual([]);
  });

  it("shows a speaker's play alone, since it takes no previous or next", async () => {
    await render(
      MediaPlaying,
      mediaPlayer(
        "speaker",
        "Office Speaker",
        "office",
        { activity: "idle" },
        { power: false, playback: ["play", "pause", "stop"], volume: "level" },
        "smart-speaker",
      ),
    );
    expect(button("Play Office Speaker")!.disabled).toBe(true);
    expect(button("Next")).toBeNull();
    expect(button("Previous")).toBeNull();
  });
});

describe("Volume on Playing", () => {
  const speaker = (
    state: Partial<NonNullable<Parameters<typeof mediaPlayer>[3]>> = {},
    volume: "level" | null = "level",
  ) =>
    mediaPlayer(
      "speaker",
      "Office Speaker",
      "office",
      { activity: "idle", volume: 40, ...state },
      { power: false, playback: ["play", "pause", "stop"], volume, mute: true },
      "smart-speaker",
    );

  it("sets a speaker's volume on a bar under its buttons, with no mute", async () => {
    await render(MediaPlaying, speaker());
    const slider = volumeBar("Office Speaker")!;
    expect(slider.value).toBe("40");
    expect(slider.disabled).toBe(false);
    expect(
      button("Play Office Speaker")!.compareDocumentPosition(slider) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.querySelector('button[aria-label^="Mute"]')).toBeNull();

    await act(async () => changeRange(slider, "55"));
    expect(sent).toEqual([{ volume: 55 }]);
  });

  it("drags the volume along the bar and sends where it ends", async () => {
    await render(MediaPlaying, speaker());
    const slider = volumeBar("Office Speaker")!;
    const bar = slider.parentElement!;
    bar.getBoundingClientRect = () => new DOMRect(0, 0, 200, 44);
    await act(async () => {
      bar.dispatchEvent(pointer("pointerdown", 100));
      bar.dispatchEvent(pointer("pointermove", 120));
    });
    expect(sent).toEqual([]);
    expect(slider.value).toBe("60");
    expect(
      bar.querySelector<HTMLElement>(".origin-left")!.style.transform,
    ).toBe("scaleX(0.6)");
    await act(async () => bar.dispatchEvent(pointer("pointerup", 150)));
    expect(sent).toEqual([{ volume: 75 }]);
  });

  it("dims a speaker's volume in its place where it has none to set", async () => {
    await render(MediaPlaying, speaker({}, null));
    const slider = volumeBar("Office Speaker")!;
    expect(slider.disabled).toBe(true);
    expect(slider.closest(".opacity-50")).not.toBeNull();
    expect(slider.parentElement!.classList).toContain("pointer-events-none");
    expect(slider.parentElement!.classList).not.toContain(
      "[touch-action:none]",
    );
  });

  it("steps a TV's volume with − and +, and repeats a held step while visible", async () => {
    vi.useFakeTimers();
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "paused",
      }),
    );
    expect(volumeBar("Living Room TV")).toBeNull();
    await press("Turn the volume down");
    expect(sent).toEqual([{ volumeStep: "down" }]);
    sent = [];
    const up = button("Turn the volume up")!;
    await act(async () => {
      up.dispatchEvent(pointer("pointerdown"));
      vi.advanceTimersByTime(700);
      up.dispatchEvent(pointer("pointerup"));
      up.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      vi.advanceTimersByTime(350);
    });
    expect(sent).toEqual([{ volumeStep: "up" }, { volumeStep: "up" }]);
    await act(async () => {
      up.dispatchEvent(pointer("pointerdown"));
      container.setAttribute("inert", "");
      vi.advanceTimersByTime(1000);
    });
    expect(sent).toHaveLength(2);
  });

  it("keeps the volume while nothing plays, and dims it while off", async () => {
    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "idle",
      }),
    );
    expect(button("Turn the volume up")!.disabled).toBe(false);
    await render(MediaPlaying, speaker({ activity: "idle" }));
    expect(volumeBar("Office Speaker")!.disabled).toBe(false);

    await render(
      MediaPlaying,
      mediaPlayer("box", "Living Room TV", "office", {
        on: false,
        activity: "idle",
      }),
    );
    expect(button("Turn the volume up")!.disabled).toBe(true);
    await press("Turn the volume up");
    expect(sent).toEqual([]);
  });

  it("dims the bar until the speaker says its volume", async () => {
    await render(
      MediaPlaying,
      mediaPlayer(
        "speaker",
        "Office Speaker",
        "office",
        null,
        { power: false, volume: "level" },
        "smart-speaker",
      ),
    );
    const slider = volumeBar("Office Speaker")!;
    expect(slider.disabled).toBe(true);
    expect(slider.closest(".opacity-50")).not.toBeNull();
  });
});

describe("Players together on Playing", () => {
  const homePod = (id: string, name: string, volume: number) =>
    mediaPlayer(
      id,
      name,
      "office",
      { activity: "playing", volume, group: "session", media: show },
      {
        power: false,
        playback: ["play", "pause", "stop", "next", "previous", "seek"],
        volume: "level",
        leave: true,
      },
      "media-player",
    );
  const big = homePod("big", "Office Big", 40);
  const mini = homePod("mini", "Office Mini", 25);
  const commands: Record<string, MediaCommand[]> = {};
  const togetherOf = (...devices: DeviceInfo[]) =>
    devices.map((device) => ({
      key: device.id,
      name: device.name,
      capability: device.capabilities[0] as Media,
      disabled: false,
      onCommand: (command: MediaCommand) =>
        (commands[device.id] ??= []).push(command),
    }));
  const renderTogether = async (...devices: DeviceInfo[]) => {
    await act(async () => {
      root.render(
        <MediaPlaying
          name={big.name}
          device={big}
          capability={big.capabilities[0] as Media}
          disabled={false}
          artwork={null}
          isArtworkMissing={false}
          onArtworkError={() => {}}
          onCommand={(command) => sent.push(command)}
          together={togetherOf(...devices)}
        />,
      );
    });
  };
  beforeEach(() => {
    for (const key of Object.keys(commands)) delete commands[key];
  });

  it("lists each player in place of the single volume, its own first", async () => {
    await renderTogether(big, mini);
    const list = container.querySelector('ul[aria-label="Playing together"]')!;
    expect(
      [...list.querySelectorAll("li")].map((row) => row.textContent),
    ).toEqual(["Office Big", "Office Mini"]);
    // One volume each, set on its own player.
    expect(volumeBar("Office Big")!.value).toBe("40");
    expect(volumeBar("Office Mini")!.value).toBe("25");
    expect(container.querySelectorAll('input[type="range"]')).toHaveLength(3);
    await act(async () => changeRange(volumeBar("Office Mini")!, "60"));
    expect(commands).toEqual({ mini: [{ volume: 60 }] });
    expect(sent).toEqual([]);
  });

  it("stops one player alone with Stop inside its row, saying so at once", async () => {
    await renderTogether(big, mini);
    const stop = button("Stop Office Mini")!;
    // Inside the row's slider, at its end, so the fill passes under it.
    expect(volumeBar("Office Mini")!.parentElement!.contains(stop)).toBe(true);
    // A press on Stop is never a drag of the volume.
    await act(async () => {
      stop.dispatchEvent(pointer("pointerdown", 9999));
      stop.dispatchEvent(pointer("pointerup", 9999));
      stop.click();
    });
    expect(commands).toEqual({ mini: [{ leave: true }] });
    expect(sent).toEqual([]);
    const stopping = button("Stopping Office Mini")!;
    expect(stopping.disabled).toBe(true);
    expect(volumeBar("Office Mini")!.disabled).toBe(true);
    expect(container.textContent).toContain("Stopping Office Mini");
    // Office Big's row goes on as it was.
    expect(volumeBar("Office Big")!.disabled).toBe(false);
  });

  it("gives Stop back when leaving fails", async () => {
    await act(async () => {
      root.render(
        <MediaPlaying
          name={big.name}
          device={big}
          capability={big.capabilities[0] as Media}
          disabled={false}
          artwork={null}
          isArtworkMissing={false}
          onArtworkError={() => {}}
          onCommand={() => {}}
          together={togetherOf(big, mini).map((player) => ({
            ...player,
            onCommand: (_command: MediaCommand, onFailure?: () => void) =>
              onFailure?.(),
          }))}
        />,
      );
    });
    await act(async () => button("Stop Office Mini")!.click());
    expect(button("Stopping Office Mini")).toBeNull();
    expect(button("Stop Office Mini")!.disabled).toBe(false);
    expect(container.textContent).toContain("Office Mini didn't stop.");
  });

  it("keeps the single volume while it plays alone", async () => {
    await renderTogether(big);
    expect(container.querySelector("ul")).toBeNull();
    expect(volumeBar("Office Big")!.value).toBe("40");
    expect(button("Stop Office Big")).toBeNull();
  });

  it("has no Stop for a player that can't leave alone", async () => {
    const tv = mediaPlayer(
      "tv",
      "Office TV",
      "office",
      { activity: "playing", volume: 30, group: "session" },
      { power: true, playback: ["play", "pause"], volume: "level" },
    );
    await renderTogether(big, tv);
    expect(button("Stop Office Big")).not.toBeNull();
    expect(button("Stop Office TV")).toBeNull();
  });
});

describe("Remote", () => {
  const icon = (label: string) =>
    button(label)?.querySelector("svg")?.getAttribute("class");

  it("holds the TV's power alone, its icon showing that it's on", async () => {
    await render(
      MediaRemote,
      mediaPlayer("box", "Living Room TV", "office", {
        on: true,
        activity: "playing",
      }),
    );
    expect(container.querySelectorAll("button")).toHaveLength(1);
    const power = button("Turn off Living Room TV")!;
    expect(power.getAttribute("data-variant")).toBe("glass");
    expect(power.textContent).toBe("");
    expect(icon("Turn off Living Room TV")).toBe("lucide lucide-power");
    await press("Turn off Living Room TV");
    expect(sent).toEqual([{ on: false }]);
  });

  it("turns it on while off, its icon crossed out", async () => {
    await render(
      MediaRemote,
      mediaPlayer("box", "Living Room TV", "office", {
        on: false,
        activity: "idle",
      }),
    );
    expect(icon("Turn on Living Room TV")).toContain("power-off");
    await press("Turn on Living Room TV");
    expect(sent).toEqual([{ on: true }]);
  });
});
