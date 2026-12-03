// @vitest-environment jsdom
import type { CapabilityInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useArtwork } from "../src/artwork";
import { coreJson } from "../src/core-fetch";
import { sectionsOfRoom, tilesOf } from "../src/device-tiles";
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
};

const view = deviceDetailFixture();
const { dialog, open, posted, tabs } = view;

it.each(["Playing", "History"])(
  "keeps the opening tint on Remote and uses the new tint on %s after visiting Playing",
  async (destination) => {
    const tv = mediaPlayer("tv", "TV", "office", {
      on: true,
      activity: "paused",
    });
    view.devices = [tv];
    const first = "data:image/png;base64,Zmlyc3Q=";
    const next = "data:image/png;base64,bmV4dA==";
    const tint = () =>
      dialog()
        .querySelector("[data-tint]:last-of-type")
        ?.getAttribute("data-tint");
    const select = (page: string) =>
      dialog()
        .querySelector<HTMLButtonElement>(`[role=tab][aria-label=${page}]`)!
        .click();

    vi.mocked(useArtwork).mockReturnValue({ url: "blob:first", field: first });
    await open("tv/player");
    expect(tint()).toBe(first);
    await act(async () => select("Remote"));

    vi.mocked(useArtwork).mockReturnValue({ url: "blob:next", field: next });
    await act(async () =>
      view.live.publish({ type: "device", id: tv.id, device: { ...tv } }),
    );
    expect(tint()).toBe(first);

    await act(async () => {
      flushSync(() => select("Playing"));
      if (destination === "History") {
        expect(tabs()).toContainEqual(["Playing", "true"]);
        expect(tint()).toBe(first);
        select("History");
      }
    });
    expect(tabs()).toContainEqual([destination, "true"]);
    expect(tint()).toBe(next);
  },
);

it.each([
  ["a TV", true, "Remote"],
  ["a speaker", false, "Volume"],
])("gives %s its History before its Activity", async (_, power, second) => {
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
  expect(tabs().map(([label]) => label)).toEqual([
    "Playing",
    second,
    "History",
    "Activity",
  ]);
});

it("keeps the Volume tab for a speaker with no volume control", async () => {
  view.devices = [
    mediaPlayer(
      "speaker",
      "Kitchen Speaker",
      "office",
      { activity: "idle" },
      { power: false, volume: null, mute: false },
      "smart-speaker",
    ),
  ];
  await open("speaker/player");
  const volume = dialog().querySelector<HTMLButtonElement>(
    '[role="tab"][aria-label="Volume"]',
  );
  expect(volume).not.toBeNull();
  await act(async () => volume!.click());
  const slider = dialog().querySelector<HTMLInputElement>(
    'input[aria-label="Kitchen Speaker volume"]',
  );
  expect(slider?.disabled).toBe(true);
});

it("shows a smart speaker with a button by its playback, and mutes its microphones from Volume", async () => {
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
  const tab = dialog().querySelector<HTMLButtonElement>(
    '[role="tab"][aria-label="Volume"]',
  )!;
  await act(async () => tab.click());
  const microphones = dialog().querySelector<HTMLButtonElement>(
    '[aria-label="Mute Speaker\'s microphones"]',
  )!;
  expect(microphones.getAttribute("aria-pressed")).toBe("false");
  expect(microphones.querySelector("svg")?.classList).toContain("lucide-mic");
  expect(microphones.previousElementSibling?.getAttribute("aria-label")).toBe(
    "Mute Speaker",
  );
  await act(async () => microphones.click());
  expect(posted()).toEqual([
    { device: "speaker", capability: "audio", command: { muted: true } },
  ]);
});

const microphonesButton = () =>
  dialog().querySelector<HTMLButtonElement>(
    '[aria-label="Mute Speaker\'s microphones"]',
  );

describe("microphone mute in device detail", () => {
  const speaker = (features: Parameters<typeof mediaPlayer>[4] = {}) =>
    mediaPlayer(
      "speaker",
      "Speaker",
      "office",
      { activity: "idle" },
      { power: false, ...features },
      "smart-speaker",
    );
  const withAudio = (capability: CapabilityInfo) => {
    const device = speaker({ mute: true });
    return { ...device, capabilities: [...device.capabilities, capability] };
  };
  const select = (label: string) =>
    act(async () =>
      dialog()
        .querySelector<HTMLButtonElement>(
          `[role="tab"][aria-label="${label}"]`,
        )!
        .click(),
    );
  const muted = { ...audio, state: { muted: true }, observed: { muted: true } };
  const pending = {
    ...muted,
    state: { muted: false },
    desired: { muted: false },
    sync: "pending" as const,
  };
  const conflict = { ...muted, sync: "conflict" as const };
  const publish = (capability: CapabilityInfo) =>
    view.live.publish({
      type: "device",
      id: "speaker",
      device: withAudio(capability),
    });
  // The microphones' own region, beside their button.
  const alert = () =>
    microphonesButton()!.parentElement!.querySelector('[role="alert"]')!;

  it("mutes microphones beside power on a smart speaker with a Remote, with no page of their own", async () => {
    const device = speaker({ power: true });
    view.devices = [
      { ...device, capabilities: [...device.capabilities, audio] },
    ];
    await open("speaker/player");
    expect(tabs().map(([label]) => label)).not.toContain("Volume");
    expect(tabs().map(([label]) => label)).not.toContain("Microphones");
    await select("Remote");
    await act(async () => microphonesButton()!.click());
    expect(posted()).toEqual([
      { device: "speaker", capability: "audio", command: { muted: true } },
    ]);
  });

  it.each([
    {
      features: {
        mutes: false,
        muteSwitch: false,
        announces: false,
        listens: false,
      },
    },
    { observed: { heardAt: "2026-11-24T09:00:00Z" } },
  ])("hides the button until mute is supported and known", async (change) => {
    view.devices = [withAudio({ ...audio, ...change })];
    await open("speaker/player");
    await select("Volume");
    expect(microphonesButton()).toBeNull();
  });

  describe("failure feedback", () => {
    const animate = vi.fn(function (this: Element, _frames: Keyframe[]) {});
    let original: PropertyDescriptor | undefined;

    beforeEach(async () => {
      animate.mockClear();
      original = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
      Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        value: animate,
      });
      view.devices = [withAudio(muted)];
      await open("speaker/player");
      await select("Volume");
    });

    afterEach(() => {
      if (original)
        Object.defineProperty(Element.prototype, "animate", original);
      else Reflect.deleteProperty(Element.prototype, "animate");
    });

    it("keeps the reported mute state, shakes red and announces each refused unmute", async () => {
      vi.mocked(coreJson).mockRejectedValue(new Error("conflict"));
      const button = microphonesButton()!;
      await act(async () => button.click());

      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(animate.mock.contexts).toEqual([
        button.querySelector('span[aria-hidden="true"]'),
        button,
      ]);
      expect(animate.mock.calls[0]?.[0]).toContainEqual(
        expect.objectContaining({ opacity: 0.65 }),
      );
      expect(animate.mock.calls[1]?.[0]).toContainEqual({
        transform: "translateX(-6px)",
      });
      const firstAnnouncement = alert().firstElementChild;
      const message = "Speaker's microphones weren't unmuted.";
      expect(firstAnnouncement?.textContent).toBe(message);
      await act(async () => button.click());
      expect(alert().firstElementChild).not.toBe(firstAnnouncement);
      expect(alert().firstElementChild?.textContent).toBe(message);
      expect(animate).toHaveBeenCalledTimes(4);
    });

    it("announces a refused mute as not muted", async () => {
      await act(async () => publish(audio));
      vi.mocked(coreJson).mockRejectedValue(new Error("conflict"));
      const button = microphonesButton()!;
      expect(button.getAttribute("aria-pressed")).toBe("false");
      await act(async () => button.click());

      expect(alert().textContent).toBe("Speaker's microphones weren't muted.");
    });

    it("says nothing when the speaker reports the mute before the request fails", async () => {
      await act(async () => publish(audio));
      let reject!: (error: Error) => void;
      vi.mocked(coreJson).mockReturnValueOnce(
        new Promise((_, fail) => {
          reject = fail;
        }),
      );
      const button = microphonesButton()!;
      await act(async () => button.click());
      await act(async () => publish(muted));
      expect(button.getAttribute("aria-pressed")).toBe("true");
      await act(async () => reject(new Error("conflict")));

      expect(alert().textContent).toBe("");
      expect(animate).not.toHaveBeenCalled();
    });

    it("shows a live conflict once for an accepted command from this client", async () => {
      const button = microphonesButton()!;
      await act(async () => {
        publish(pending);
        publish(conflict);
      });
      expect(alert().textContent).toBe("");
      expect(animate).not.toHaveBeenCalled();

      vi.mocked(coreJson).mockResolvedValueOnce(pending);
      await act(async () => button.click());
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(button.querySelector("svg")?.classList).toContain(
        "lucide-mic-off",
      );

      await act(async () => publish(conflict));
      expect(button.disabled).toBe(false);
      expect(alert().textContent).toBe(
        "Speaker's microphones weren't unmuted.",
      );
      await act(async () => publish(conflict));
      expect(animate).toHaveBeenCalledTimes(2);
    });
  });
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
