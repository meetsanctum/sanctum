// @vitest-environment jsdom
import type { CapabilityInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { useArtwork } from "../src/artwork";
import { coreJson } from "../src/core-fetch";
import { sectionsOfRoom } from "../src/device-tile-sections";
import { tilesOf } from "../src/device-tiles";
import { missingArtworkTint } from "../src/media-detail";
import { button, deviceDetailFixture } from "./device-detail-fixture";
import { mediaPlayer, places, plug } from "./place-pages-fixtures";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

const audio: CapabilityInfo = {
  id: "audio",
  kind: "audio",
  features: {
    mutes: true,
    muteSwitch: false,
    announces: false,
    listens: false,
  },
  state: { muted: false },
  observed: { muted: false },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
};

const view = deviceDetailFixture();
const { dialog, open, tabs } = view;

it("shows the current picture only on Playing and tints Remote with it", async () => {
  const tv = mediaPlayer("tv", "TV", "office", {
    on: true,
    activity: "paused",
  });
  view.devices = [tv];
  const first = "data:image/png;base64,Zmlyc3Q=";
  const next = "data:image/png;base64,bmV4dA==";
  // The tint showing, not one fading out.
  const tint = () =>
    [...dialog().querySelectorAll("[data-tint]")]
      .filter((layer) => !layer.classList.contains("opacity-0"))
      .at(-1)
      ?.getAttribute("data-tint") ?? null;
  const backdropImage = () =>
    dialog().querySelector('[data-slot="overlay-backdrop"] img');
  const select = (page: string) =>
    act(async () =>
      dialog()
        .querySelector<HTMLButtonElement>(`[role=tab][aria-label=${page}]`)!
        .click(),
    );

  vi.mocked(useArtwork).mockReturnValue({ url: "blob:first", field: first });
  await open("tv/player");
  expect(tint()).toBe(first);
  expect(backdropImage()?.getAttribute("src")).toBe("blob:first");
  await select("Remote");
  expect(tint()).toBe(first);
  expect(backdropImage()).toBeNull();

  vi.mocked(useArtwork).mockReturnValue({ url: "blob:next", field: next });
  await act(async () =>
    view.live.publish({ type: "device", id: tv.id, device: { ...tv } }),
  );
  expect(tint()).toBe(next);

  await select("History");
  expect(tabs()).toContainEqual(["History", "true"]);
  expect(tint()).toBeNull();
  expect(backdropImage()).toBeNull();
  await select("Remote");
  expect(tint()).toBe(next);
  await select("Playing");
  expect(backdropImage()?.getAttribute("src")).toBe("blob:next");
});

it.each([
  ["a TV with power", true, ["Playing", "Remote", "History", "Activity"]],
  ["a speaker without", false, ["Playing", "History", "Activity"]],
])("gives %s its pages", async (_, power, pages) => {
  view.devices = [
    mediaPlayer(
      "tv",
      "TV",
      "office",
      { activity: "paused" },
      { power, volume: "level" },
    ),
  ];
  await open("tv/player");
  expect(tabs().map(([label]) => label)).toEqual(pages);
});

it("shows a smart speaker with a button by its playback, its volume on Playing and no mute", async () => {
  const speaker = mediaPlayer(
    "speaker",
    "Speaker",
    "office",
    { activity: "idle", volume: 40, muted: false },
    { power: false, volume: "level", mute: true },
  );
  view.devices = [
    {
      ...speaker,
      type: "smart-speaker",
      capabilities: [button, ...speaker.capabilities, audio],
    },
  ];
  const sections = sectionsOfRoom(
    "en",
    tilesOf("en", view.devices, places),
    view.devices,
  );
  expect(sections.map(({ id, tiles }) => [id, tiles[0]?.capabilityId])).toEqual(
    [["media", "player"]],
  );
  await open("speaker/player");
  expect(tabs().map(([label]) => label)).not.toContain("Microphones");
  expect(
    dialog().querySelector<HTMLInputElement>(
      'input[aria-label="Speaker volume"]',
    )?.value,
  ).toBe("40");
  expect(dialog().querySelector('[aria-label^="Mute"]')).toBeNull();
});

it("adjusts volume without swiping away from Playing", async () => {
  view.devices = [
    mediaPlayer(
      "speaker",
      "Speaker",
      "office",
      { activity: "idle", volume: 75 },
      { power: false, volume: "level" },
      "smart-speaker",
    ),
  ];
  await open("speaker/player");
  const bar = dialog().querySelector(
    'input[aria-label="Speaker volume"]',
  )!.parentElement!;
  bar.getBoundingClientRect = () => new DOMRect(0, 0, 200, 44);

  const dragLeft = (target: Element) =>
    act(async () => {
      for (const [type, clientX] of [
        ["pointerdown", 150],
        ["pointermove", 75],
        ["pointerup", 50],
      ] as const) {
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button: 0,
            clientX,
            pointerId: 1,
            pointerType: "touch",
            isPrimary: true,
          }),
        );
      }
    });

  await dragLeft(bar);
  expect(tabs()).toContainEqual(["Playing", "true"]);
  expect(view.posted()).toEqual([
    { device: "speaker", capability: "player", command: { volume: 25 } },
  ]);

  await dragLeft(bar.closest("[data-slot=swipe-page-content]")!);
  expect(tabs()).toContainEqual(["History", "true"]);
});

const groupSpeaker = (id: string, name: string) =>
  mediaPlayer(
    id,
    name,
    "office",
    { activity: "playing", volume: 25, group: "session" },
    { power: false, volume: "level" },
    "smart-speaker",
  );
const playerList = () =>
  dialog().querySelector<HTMLUListElement>(
    'ul[aria-label="Playing together"]',
  )!;
const volumeOf = (name: string) =>
  playerList().querySelector<HTMLInputElement>(
    `input[aria-label="${name} volume"]`,
  )!;
const touchRow = (
  slider: HTMLInputElement,
  type: string,
  clientX: number,
  clientY = 20,
) =>
  slider.parentElement!.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      clientX,
      clientY,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
    }),
  );

it("lists the opened speaker first and sends a horizontal drag to the selected peer", async () => {
  const alpha = groupSpeaker("alpha", "Alpha");
  alpha.capabilities[0]!.id = "alpha-player";
  view.devices = [
    groupSpeaker("beta", "Beta"),
    alpha,
    groupSpeaker("zulu", "Zulu"),
  ];
  await open("zulu/player");
  expect([...playerList().children].map((row) => row.textContent)).toEqual([
    "Zulu",
    "Alpha",
    "Beta",
  ]);

  const slider = volumeOf("Alpha");
  slider.parentElement!.getBoundingClientRect = () =>
    new DOMRect(20, 0, 200, 48);
  await act(async () => {
    touchRow(slider, "pointerdown", 70);
    touchRow(slider, "pointermove", 140);
  });
  expect(slider.value).toBe("60");
  expect(
    slider.parentElement!.querySelector<HTMLElement>("span")!.style.transform,
  ).toBe("scaleX(0.6)");
  expect(view.posted()).toEqual([]);

  await act(async () => touchRow(slider, "pointerup", 170));
  expect(view.posted()).toEqual([
    { device: "alpha", capability: "alpha-player", command: { volume: 75 } },
  ]);
  expect(tabs()).toContainEqual(["Playing", "true"]);
});

it("lets a vertical touch scroll cancel the row's volume preview without sending it", async () => {
  view.devices = [groupSpeaker("alpha", "Alpha"), groupSpeaker("beta", "Beta")];
  await open("alpha/player");
  const slider = volumeOf("Beta");
  const row = slider.parentElement!;
  expect(row.classList).toContain("[touch-action:pan-y]");
  row.getBoundingClientRect = () => new DOMRect(0, 0, 200, 48);
  await act(async () => touchRow(slider, "pointerdown", 150));
  expect(slider.value).toBe("75");
  await act(async () => {
    touchRow(slider, "pointercancel", 150, -30);
    touchRow(slider, "lostpointercapture", 150, -30);
  });
  expect(slider.value).toBe("25");
  expect(view.posted()).toEqual([]);

  await act(async () => {
    touchRow(slider, "pointerdown", 100);
    touchRow(slider, "pointerup", 100);
  });
  expect(view.posted()).toEqual([
    { device: "beta", capability: "player", command: { volume: 50 } },
  ]);
});

it("sends a row's drag across that its host reports as cancelled", async () => {
  view.devices = [groupSpeaker("alpha", "Alpha"), groupSpeaker("beta", "Beta")];
  await open("alpha/player");
  const slider = volumeOf("Beta");
  slider.parentElement!.getBoundingClientRect = () =>
    new DOMRect(0, 0, 200, 48);
  await act(async () => {
    touchRow(slider, "pointerdown", 100);
    touchRow(slider, "pointermove", 160);
    touchRow(slider, "pointercancel", 160);
    touchRow(slider, "lostpointercapture", 160);
  });
  expect(view.posted()).toEqual([
    { device: "beta", capability: "player", command: { volume: 80 } },
  ]);
});

it("repeats a held volume step on a grouped player's row", async () => {
  const tv = mediaPlayer("tv", "TV", "office", {
    activity: "playing",
    group: "session",
  });
  view.devices = [groupSpeaker("alpha", "Alpha"), tv];
  await open("alpha/player");
  const up = playerList().querySelector<HTMLButtonElement>(
    '[aria-label="TV volume"] button[aria-label="Turn the volume up"]',
  )!;
  vi.useFakeTimers();
  const pointer = {
    bubbles: true,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };
  await act(async () => {
    up.dispatchEvent(new PointerEvent("pointerdown", pointer));
    vi.advanceTimersByTime(700);
    up.dispatchEvent(new PointerEvent("pointerup", pointer));
    up.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  });
  const step = {
    device: "tv",
    capability: "player",
    command: { volumeStep: "up" },
  };
  expect(view.posted()).toEqual([step, step]);
});

it("updates the clip edge on scroll and when the scroll viewport resizes", async () => {
  const observations = new Map<Element, (() => void)[]>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {}
      observe(element: Element) {
        const callbacks = observations.get(element) ?? [];
        callbacks.push(this.callback);
        observations.set(element, callbacks);
      }
      disconnect() {}
    },
  );
  view.devices = [groupSpeaker("alpha", "Alpha"), groupSpeaker("beta", "Beta")];
  await open("alpha/player");
  vi.useFakeTimers();
  const list = playerList();
  const controls = list.parentElement!.previousElementSibling!;
  const viewport = list.closest("[data-slot=scroll-area-viewport]")!;
  let listTop = 120;
  let controlsBottom = 100;
  list.getBoundingClientRect = () => new DOMRect(0, listTop, 200, 104);
  controls.getBoundingClientRect = () =>
    new DOMRect(0, controlsBottom - 80, 200, 80);
  const scroll = () =>
    act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
      vi.advanceTimersToNextFrame();
    });
  const clipEdge = () => list.style.getPropertyValue("--under");

  await scroll();
  expect(clipEdge()).toBe("-20px");
  listTop = 40;
  await scroll();
  expect(clipEdge()).toBe("60px");

  controlsBottom = 120;
  await act(async () => {
    observations.get(viewport)?.forEach((notify) => notify());
    vi.advanceTimersToNextFrame();
  });
  expect(clipEdge()).toBe("80px");
});

it.each(["player", "relay"])(
  "reads History for the %s tile on a device with media and a switch",
  async (capability) => {
    const tv = mediaPlayer("tv", "TV", "office", { activity: "idle" });
    view.devices = [
      {
        ...tv,
        capabilities: [
          ...tv.capabilities,
          { ...plug.capabilities[0]!, id: "relay" },
        ],
      },
    ];
    await open(`tv/${capability}`);
    const historyTab = dialog().querySelector<HTMLButtonElement>(
      '[role="tab"][aria-label="History"]',
    )!;
    await act(async () => historyTab.click());

    expect(
      vi
        .mocked(coreJson)
        .mock.calls.map(([path]) => path)
        .filter((path) => path.startsWith("/api/history/states?"))
        .map((path) =>
          new URL(path, "http://core").searchParams.get("capability"),
        ),
    ).toEqual([capability]);
  },
);

it("asks for the same artwork again when the detail is reopened", async () => {
  const hash = "a".repeat(64);
  view.devices = [
    mediaPlayer("tv", "TV", "office", {
      on: true,
      activity: "paused",
      media: { artwork: hash },
    }),
  ];
  await open("tv/player");
  expect(useArtwork).toHaveBeenLastCalledWith(hash);
  await view.render("tv/player", { open: false });
  expect(useArtwork).toHaveBeenLastCalledWith(null);
  await open("tv/player");
  expect(useArtwork).toHaveBeenLastCalledWith(hash);
});

it("uses the placeholder tint on image failure and the new tint on replacement", async () => {
  const tv = mediaPlayer("tv", "TV", "office", {
    on: true,
    activity: "paused",
    media: { artwork: "a".repeat(64) },
  });
  view.devices = [tv];
  const image = () => dialog().querySelector("img");
  const tint = () =>
    dialog()
      .querySelector("[data-tint]:last-of-type")
      ?.getAttribute("data-tint");

  vi.mocked(useArtwork).mockReturnValue({ url: "blob:broken", field: null });
  await open("tv/player");
  await act(async () => image()!.dispatchEvent(new Event("error")));
  expect(image()).toBeNull();
  expect(tint()).toBe(missingArtworkTint);

  const replacement = {
    url: "blob:next",
    field: "data:image/png;base64,bmV4dA==",
  };
  vi.mocked(useArtwork).mockReturnValue(replacement);
  await act(async () =>
    view.live.publish({ type: "device", id: tv.id, device: { ...tv } }),
  );
  expect(image()?.getAttribute("src")).toBe(replacement.url);
  expect(tint()).toBe(replacement.field);
});
