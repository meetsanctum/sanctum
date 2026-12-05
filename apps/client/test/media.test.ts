import { deviceCategories, type DeviceInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { sectionsOfRoom, tilesIn } from "../src/device-tile-sections";
import { tilesOf } from "../src/device-tiles";
import {
  canPlayPause,
  mediaSummary,
  mediaText,
  mediaTileText,
  playersTogether,
  playPauseCommand,
  type Media,
} from "../src/media";
import { light, mediaPlayer, places } from "./place-pages-fixtures";

// What media players say: on a tile, in the detail's header and in Media's
// summary, and when a tile's round button can play or pause one.

const show = {
  title: "The Long Way Round",
  series: "The Long Way Round",
  season: 2,
  episode: 4,
};
const playerOf = (device: DeviceInfo) => device.capabilities[0] as Media;
const tiles = (devices: DeviceInfo[]) =>
  tilesOf("en", devices, places, new Map());

describe("a media player's words", () => {
  const tileSays = (state: Media["state"]) =>
    mediaTileText("en", playerOf(mediaPlayer("box", "Box", "office", state)))
      .text;
  const detailSays = (state: Media["state"]) =>
    mediaText("en", playerOf(mediaPlayer("box", "Box", "office", state)));

  it("say on a tile what plays, by its title or else its app, as its icon shows whether it plays", () => {
    expect(tileSays({ on: true, activity: "playing", media: show })).toBe(
      "The Long Way Round",
    );
    expect(
      tileSays({
        on: true,
        activity: "paused",
        app: { id: "tv.example", name: "TV" },
        media: null,
      }),
    ).toBe("TV");
    expect(tileSays({ on: true, activity: "loading", media: show })).toBe(
      "Loading · The Long Way Round",
    );
    expect(tileSays({ on: true, activity: "loading" })).toBe("Loading");
  });

  it("say on a tile On with the app that is open while nothing plays, Off, or nothing at all", () => {
    expect(
      tileSays({
        on: true,
        activity: "idle",
        app: { id: "a", name: "Netflix" },
      }),
    ).toBe("On · Netflix");
    expect(tileSays({ on: false, activity: "idle", media: show })).toBe("Off");
    expect(tileSays({ on: true, activity: "idle" })).toBe("");
    expect(tileSays(null)).toBe("");
    // A speaker says nothing of power.
    expect(tileSays({ activity: "idle" })).toBe("");
  });

  it("say only what it does in its detail, which shows what plays", () => {
    expect(detailSays({ on: true, activity: "playing", media: show })).toBe(
      "Playing",
    );
    expect(detailSays({ on: true, activity: "paused", media: show })).toBe(
      "Paused",
    );
    expect(
      detailSays({
        on: true,
        activity: "idle",
        app: { id: "a", name: "Netflix" },
      }),
    ).toBe("On · Netflix");
    expect(detailSays({ on: false, activity: "idle", media: show })).toBe(
      "Off",
    );
    expect(detailSays({ on: true, activity: "idle" })).toBe("Not playing");
    expect(detailSays(null)).toBe("Not playing");
  });

  it("say Not responding when it missed the last command", () => {
    const device = mediaPlayer("box", "Box", "office", {
      on: true,
      activity: "playing",
    });
    const missed = { ...playerOf(device), sync: "conflict" } as Media;
    expect(mediaTileText("en", missed)).toEqual({ text: "Not responding" });
    expect(mediaText("en", missed)).toBe("Not responding");
  });
});

describe("a media player's tile", () => {
  it("is White while it plays, and its round button pauses it", () => {
    const [tile] = tiles([
      mediaPlayer("box", "Box", "office", {
        on: true,
        activity: "playing",
        media: show,
      }),
    ]);
    expect(tile).toMatchObject({
      kind: "media",
      status: "The Long Way Round",
      look: "on",
      on: true,
      media: {
        playing: true,
        canPlayPause: true,
        scrollStatus: true,
        playbackDescription: "Playing",
      },
    });
    expect(playPauseCommand(tile!)).toEqual({ activity: "paused" });
  });

  it("plays what is paused, and can do nothing while off, idle or offline", () => {
    const can = (state: Media["state"], features = {}) =>
      canPlayPause(
        playerOf(mediaPlayer("box", "Box", "office", state, features)),
      );
    expect(can({ on: true, activity: "paused", media: show })).toBe(true);
    expect(can({ on: true, activity: "idle" })).toBe(false);
    expect(can({ on: false, activity: "paused" })).toBe(false);
    expect(can(null)).toBe(false);
    // Not where the player can't pause.
    expect(
      can({ on: true, activity: "playing" }, { playback: ["play", "stop"] }),
    ).toBe(false);
    // Nor where the app playing doesn't take it now.
    expect(can({ on: true, activity: "playing", takes: ["play"] })).toBe(false);
    expect(can({ on: true, activity: "playing", takes: ["pause"] })).toBe(true);
    const [offline] = tiles([
      {
        ...mediaPlayer("box", "Box", "office", {
          on: true,
          activity: "playing",
        }),
        availability: "offline",
      },
    ]);
    expect(offline).toMatchObject({
      status: "Offline",
      disabled: true,
      media: { playing: false, canPlayPause: false },
    });
    expect(offline?.media?.scrollStatus).toBeUndefined();
  });

  it("is under Media, on its room's page as on Media's", () => {
    const devices = [
      mediaPlayer("box", "Box", "office", { on: true, activity: "idle" }),
    ];
    const shown = tiles(devices);
    const media = deviceCategories.find((each) => each.id === "media")!;
    expect(tilesIn(media, shown).map((tile) => tile.name)).toEqual(["Box"]);
    expect(
      sectionsOfRoom("en", shown, devices).map((section) => section.title),
    ).toEqual(["Media"]);
  });

  it("keeps the room tile's state and control on the same player", () => {
    const device = mediaPlayer("box", "Box", "office", {
      on: true,
      activity: "paused",
      media: { title: "First" },
    });
    device.capabilities.push({
      ...playerOf(device),
      id: "second",
      state: { on: true, activity: "playing", media: { title: "Second" } },
    });
    device.capabilities.push(
      ...light("light", "Light", "office", false).capabilities,
    );
    const sections = sectionsOfRoom("en", tiles([device]), [device]);
    expect(
      sections.find((section) => section.id === "media")?.tiles,
    ).toMatchObject([
      {
        key: "box/player",
        capabilityId: "player",
        status: "First",
        media: { playing: false },
      },
    ]);
    expect(
      sections.find((section) => section.id === "lights")?.tiles,
    ).toHaveLength(1);
  });
});

describe("Media's summary", () => {
  it("counts what plays by what each player is shown as, in Title Case", () => {
    const devices = [
      mediaPlayer(
        "box",
        "Box",
        "office",
        {
          on: true,
          activity: "playing",
        },
        {},
        "tv",
      ),
      mediaPlayer(
        "speaker",
        "Speaker",
        "hall",
        { activity: "idle" },
        {},
        "smart-speaker",
      ),
      mediaPlayer("other", "Other", "attic", { on: true, activity: "paused" }),
    ];
    expect(
      mediaSummary("en", tiles(devices), devices).map(({ title, status }) => [
        title,
        status,
      ]),
    ).toEqual([
      ["TVs", "1 playing"],
      ["Smart Speakers", "Not playing"],
      ["Media Players", "Not playing"],
    ]);
  });

  it("counts players on devices whose primary type belongs to another category", () => {
    const device = mediaPlayer("box", "Box", "office", { activity: "playing" });
    device.type = "light";
    device.capabilities.push(
      ...light("light", "Light", "office", false).capabilities,
    );
    expect(mediaSummary("en", tiles([device]), [device])).toEqual([
      { type: "media-player", title: "Media Players", status: "1 playing" },
    ]);
  });
});

describe("players sharing a stream", () => {
  const playing = (
    id: string,
    group?: string,
    more: Partial<Media["state"] & object> = {},
  ) =>
    mediaPlayer(id, id, "office", {
      activity: "playing",
      ...(group ? { group } : {}),
      ...more,
    });
  const ids = (device: DeviceInfo, devices: DeviceInfo[]) =>
    playersTogether(devices, device, playerOf(device)).map(
      ({ device }) => device.id,
    );

  it("are its driver's available players in its group that are neither off nor idle", () => {
    const big = playing("big", "session");
    const mini = playing("mini", "session", { activity: "paused" });
    const loading = playing("loading", "session", { activity: "loading" });
    const other = playing("other", "elsewhere");
    const idle = playing("idle", "session", { activity: "idle" });
    const off = playing("off", "session", { on: false });
    const offline = {
      ...playing("offline", "session"),
      availability: "offline" as const,
    };
    const otherApp = {
      ...playing("app", "session"),
      driver: "sanctum.example",
    };
    const all = [big, mini, loading, other, idle, off, offline, otherApp];
    expect(ids(big, all)).toEqual(["big", "mini", "loading"]);
    for (const unavailable of [idle, off, offline]) {
      expect(ids(unavailable, all)).toEqual([]);
    }
  });

  it("are none for a player in no group", () => {
    const alone = playing("alone");
    expect(ids(alone, [alone, playing("big", "session")])).toEqual([]);
  });
});
