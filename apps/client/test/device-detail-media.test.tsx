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
  // Its History is read closely, on solid Carbon.
  expect(tint()).toBe("var(--carbon)");
  expect(
    [...dialog().querySelectorAll<HTMLElement>("[data-tint]")]
      .filter((layer) => !layer.classList.contains("opacity-0"))
      .at(-1)?.style.background,
  ).toBe("var(--carbon)");
  expect(backdropImage()).toBeNull();
  await select("Remote");
  expect(tint()).toBe(next);
  await select("Playing");
  expect(backdropImage()?.getAttribute("src")).toBe("blob:next");
});

it.each([
  [
    "a TV with power",
    true,
    ["Playing", "Remote", "History", "Activity", "Settings"],
  ],
  ["a speaker without", false, ["Playing", "History", "Activity", "Settings"]],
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
const subtitle = () => dialog().querySelector("header p")?.textContent;

it("names the players sharing its stream in its header, with only its own volume", async () => {
  view.devices = [groupSpeaker("beta", "Beta"), groupSpeaker("alpha", "Alpha")];
  await open("alpha/player");
  expect(subtitle()).toBe("Office · Playing with Beta");
  expect(dialog().querySelector("ul")).toBeNull();
  expect(
    [...dialog().querySelectorAll('input[type="range"]')].map((each) =>
      each.getAttribute("aria-label"),
    ),
  ).toEqual(["Alpha volume"]);

  view.devices = [
    groupSpeaker("beta", "Beta"),
    groupSpeaker("alpha", "Alpha"),
    groupSpeaker("zulu", "Zulu"),
  ];
  await open("zulu/player");
  expect(subtitle()).toBe("Office · Playing with 2 others");
});

it("says only its status while it plays alone", async () => {
  view.devices = [groupSpeaker("alpha", "Alpha")];
  await open("alpha/player");
  expect(subtitle()).toBe("Office · Playing");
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
