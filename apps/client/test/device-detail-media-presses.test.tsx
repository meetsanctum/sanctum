// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceInfo,
  MediaState,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { isMedia, type Media } from "../src/media";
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
const playingPart = tv().capabilities.find(isMedia)!;
const pendingPause: Media = {
  ...playingPart,
  state: { ...playing, activity: "paused" },
  desired: { activity: "paused" },
  sync: "pending",
};
const pauseConflict: Media = { ...playingPart, sync: "conflict" };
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

function commandAnswers() {
  const command = vi.fn<() => Promise<CapabilityInfo>>();
  const base = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation((path, init) =>
    path === "/api/devices/command" ? command() : base(path, init),
  );
  return command;
}

// The core refuses every command from here on, as it does a playback step
// the playing app doesn't take.
function refuseCommands(answer?: Promise<never>) {
  const command = commandAnswers();
  if (answer) command.mockReturnValue(answer);
  else command.mockRejectedValue(new Error("conflict"));
}

function deferRefusal() {
  let reject!: (error: Error) => void;
  refuseCommands(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  return () => reject(new Error("conflict"));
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

  it("announces both skips refused in the same update", async () => {
    view.devices = [tv()];
    await open("tv/player");
    refuseCommands();
    const next = control("Next");
    const previous = control("Previous");
    await act(async () => {
      next.click();
      previous.click();
    });

    expect(shown()).toHaveLength(4);
    expect(shown()).toEqual(
      expect.arrayContaining([...failedOn(next), ...failedOn(previous)]),
    );
    expect(heard(pageOf(next))).toBe(
      "TV didn't skip forward. TV didn't skip back.",
    );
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
    const refuse = deferRefusal();
    const toggle = control("Pause TV");
    await act(async () => toggle.click());
    await publish(tv({ ...playing, activity: "paused" }));
    await act(async () => refuse());

    expect(animate).not.toHaveBeenCalled();
    expect(heard(dialog())).toBe("");
  });

  it.each([false, true])(
    "shows an unconfirmed pause on its button (with a skip: %s)",
    async (skip) => {
      view.devices = [tv()];
      await open("tv/player");
      commandAnswers().mockResolvedValue(pendingPause);
      const toggle = control("Pause TV");
      await act(async () => toggle.click());

      expect(control("Play TV")).toBe(toggle);
      expect(shown()).toEqual([]);
      expect(heard(pageOf(toggle))).toBe("");
      if (skip) {
        await act(async () => control("Next").click());
        expect(posted().at(-1)).toMatchObject({
          command: { playback: "next" },
        });
      }

      const conflict = { ...tv(), capabilities: [pauseConflict] };
      await publish(conflict);
      expect(control("Pause TV")).toBe(toggle);
      expect(shown()).toEqual(failedOn(toggle));
      expect(heard(pageOf(toggle))).toBe("TV didn't pause.");

      const alert = pageOf(toggle).querySelector('[role="alert"]')!;
      const message = alert.firstElementChild;
      await publish(conflict);
      expect(shown()).toEqual(failedOn(toggle));
      expect(alert.firstElementChild).toBe(message);
    },
  );

  it("shows a refused Play when the last report still predates Pause", async () => {
    const state: MediaState = { ...playing, takes: ["pause"] };
    view.devices = [tv(state)];
    await open("tv/player");
    commandAnswers()
      .mockResolvedValueOnce({
        ...pendingPause,
        observed: state,
        state: { ...state, activity: "paused" },
      })
      .mockRejectedValueOnce(new Error("conflict"));
    const toggle = control("Pause TV");
    await act(async () => toggle.click());

    expect(control("Play TV")).toBe(toggle);
    expect(toggle.disabled).toBe(false);
    expect(toggle.hasAttribute("aria-describedby")).toBe(false);
    await act(async () => toggle.click());

    expect(posted().at(-1)).toMatchObject({ command: { activity: "playing" } });
    expect(shown()).toEqual(failedOn(toggle));
    expect(heard(pageOf(toggle))).toBe("TV didn't play.");
  });
});

describe("the volume on Playing, and Remote", () => {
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

  it("shows a refused volume step on its button, on Playing", async () => {
    view.devices = [tv()];
    await open("tv/player");
    refuseCommands();
    const down = control("Turn the volume down");
    await act(async () => down.click());

    expect(shown()).toEqual(failedOn(down));
    expect(heard(pageOf(down))).toBe("TV's volume wasn't turned down.");
    expect(pageOf(down)).toBe(pageOf(control("Next")));
  });

  it("announces a refused volume step after the opened player leaves the group", async () => {
    const current = tv({ ...playing, group: "session" });
    const peer = mediaPlayer("peer", "Peer", "office", {
      activity: "playing",
      group: "session",
    });
    view.devices = [current, peer];
    await open("tv/player");
    const refuse = deferRefusal();
    const group = dialog().querySelector('ul[aria-label="Playing together"]')!;
    const down = control("Turn the volume down");
    expect(group.contains(down)).toBe(true);
    await act(async () => down.click());

    await publish(tv());
    expect(group.isConnected).toBe(false);
    const singleDown = control("Turn the volume down");
    await act(async () => refuse());

    expect(heard(pageOf(singleDown))).toBe("TV's volume wasn't turned down.");
    expect(shown()).toEqual(failedOn(singleDown));
  });

  it("restores the volume bar when its preview is refused", async () => {
    view.devices = [speaker];
    await open("speaker/player");
    const refuse = deferRefusal();
    const slider = dialog().querySelector<HTMLInputElement>(
      'input[type="range"][aria-label="Speaker volume"]',
    )!;
    expect(slider.value).toBe("40");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(slider, "70");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(posted()).toEqual([
      { device: "speaker", capability: "player", command: { volume: 70 } },
    ]);
    expect(slider.value).toBe("70");
    await act(async () => refuse());

    expect(slider.value).toBe("40");
    expect(heard(pageOf(slider))).toBe("Speaker's volume wasn't changed.");
  });
});
