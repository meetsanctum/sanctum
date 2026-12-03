// @vitest-environment jsdom
import type { DeviceInfo, MediaState } from "@meetsanctum/app-sdk";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { deviceDetailFixture } from "./device-detail-fixture";
import { mediaPlayer } from "./place-pages-fixtures";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

// A press on a player's pages that the core refuses shows on the button
// pressed, and a screen reader hears it, as a tile's does.

const view = deviceDetailFixture();
const { dialog, open, posted } = view;

const playing: MediaState = {
  on: true,
  activity: "playing",
  app: { id: "com.example.video", name: "Video" },
  media: { title: "The Long Way Round" },
};
const tv = (state: MediaState = playing) =>
  mediaPlayer("tv", "TV", "office", state);
const speaker = mediaPlayer(
  "speaker",
  "Speaker",
  "office",
  { activity: "idle", volume: 40, muted: false },
  { power: false, volume: "level", mute: true },
  "smart-speaker",
);

const animate = vi.fn(function (this: Element, _frames: Keyframe[]) {});
let original: PropertyDescriptor | undefined;

beforeEach(() => {
  animate.mockClear();
  original = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
});

afterEach(() => {
  if (original) Object.defineProperty(Element.prototype, "animate", original);
  else Reflect.deleteProperty(Element.prototype, "animate");
});

const control = (label: string) =>
  dialog().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const select = (label: string) =>
  act(async () =>
    dialog()
      .querySelector<HTMLButtonElement>(`[role="tab"][aria-label="${label}"]`)!
      .click(),
  );
// What a page's screen reader heard: its own region, beside the buttons.
const heard = (page: Element) =>
  [...page.querySelectorAll('[role="alert"]')]
    .map((each) => each.textContent)
    .join("");
const pageOf = (button: Element) =>
  button.closest('[role="tabpanel"]') ?? dialog();
// The elements that animated: a button's wash, then the button.
const shown = () => animate.mock.contexts;
const failedOn = (button: HTMLButtonElement) => [
  button.querySelector('span[aria-hidden="true"]'),
  button,
];

// The core refuses every command from here on, as it does a playback step
// the playing app doesn't take.
function refuseCommands(answer?: Promise<never>) {
  const base = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation((path, init) =>
    path === "/api/devices/command"
      ? (answer ?? Promise.reject(new Error("conflict")))
      : base(path, init),
  );
}

const publish = (device: DeviceInfo) =>
  act(async () => view.live.publish({ type: "device", id: device.id, device }));

describe("Playing", () => {
  it("shows a refused next on next alone, and says so", async () => {
    view.devices = [tv()];
    await open("tv/player");
    refuseCommands();
    const next = control("Next");
    await act(async () => next.click());

    expect(posted()).toEqual([
      { device: "tv", capability: "player", command: { playback: "next" } },
    ]);
    expect(shown()).toEqual(failedOn(next));
    expect(animate.mock.calls[0]?.[0]).toContainEqual(
      expect.objectContaining({ opacity: 0.65 }),
    );
    expect(heard(pageOf(next))).toBe("TV didn't skip forward.");

    const previous = control("Previous");
    await act(async () => previous.click());
    expect(shown().slice(2)).toEqual(failedOn(previous));
    expect(heard(pageOf(next))).toBe("TV didn't skip back.");
  });

  it("says a refused press again each time", async () => {
    view.devices = [tv()];
    await open("tv/player");
    refuseCommands();
    const next = control("Next");
    await act(async () => next.click());
    const first =
      pageOf(next).querySelector('[role="alert"]')!.firstElementChild;
    await act(async () => next.click());

    const again =
      pageOf(next).querySelector('[role="alert"]')!.firstElementChild;
    expect(again).not.toBe(first);
    expect(again?.textContent).toBe("TV didn't skip forward.");
    expect(animate).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["pause", "Pause TV", playing, "TV didn't pause."],
    ["play", "Play TV", { ...playing, activity: "paused" }, "TV didn't play."],
  ] as const)(
    "shows a refused %s on its button",
    async (_, label, state, words) => {
      view.devices = [tv(state)];
      await open("tv/player");
      refuseCommands();
      const toggle = control(label);
      await act(async () => toggle.click());

      expect(shown()).toEqual(failedOn(toggle));
      expect(heard(pageOf(toggle))).toBe(words);
    },
  );

  it("shows nothing when the player reports the pause before the refusal", async () => {
    view.devices = [tv()];
    await open("tv/player");
    let reject!: (error: Error) => void;
    refuseCommands(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    const toggle = control("Pause TV");
    await act(async () => toggle.click());
    await publish(tv({ ...playing, activity: "paused" }));
    await act(async () => reject(new Error("conflict")));

    expect(animate).not.toHaveBeenCalled();
    expect(heard(dialog())).toBe("");
  });
});

describe("Remote and Volume", () => {
  it("shows a refused power on power, and nothing on Playing", async () => {
    view.devices = [tv()];
    await open("tv/player");
    await select("Remote");
    refuseCommands();
    const power = control("Turn off TV");
    await act(async () => power.click());

    expect(shown()).toEqual(failedOn(power));
    expect(heard(pageOf(power))).toBe("TV didn't turn off.");
    expect(heard(pageOf(control("Next")))).toBe("");
  });

  it("shows a refused volume step on its button", async () => {
    view.devices = [tv()];
    await open("tv/player");
    await select("Remote");
    refuseCommands();
    const down = control("Turn the volume down");
    await act(async () => down.click());

    expect(shown()).toEqual(failedOn(down));
    expect(heard(pageOf(down))).toBe("TV's volume wasn't turned down.");
  });

  it("shows a refused mute on mute", async () => {
    view.devices = [speaker];
    await open("speaker/player");
    await select("Volume");
    refuseCommands();
    const mute = control("Mute Speaker");
    await act(async () => mute.click());

    expect(shown()).toEqual(failedOn(mute));
    expect(heard(pageOf(mute))).toBe("Speaker wasn't muted.");
  });
});
