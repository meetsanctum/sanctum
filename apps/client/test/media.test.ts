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
  type Media,
} from "../src/media";
import { light, mediaPlayer, places } from "./place-pages-fixtures";

// What media players say: on a tile, in the detail's header and in Media's
// summary; what a tile shows in place of its round; and when the detail's
// button can play or pause one.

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

  const tileTells = (state: Media["state"]) =>
    mediaTileText("en", playerOf(mediaPlayer("box", "Box", "office", state)));

  it("say on a tile what plays, by its title or else its app, while it plays or is paused", () => {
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
  });

  it("say nothing on a tile otherwise, and tell a screen reader what it is doing", () => {
    expect(tileTells({ on: true, activity: "loading", media: show })).toEqual({
      text: "",
      playbackDescription: "Loading · The Long Way Round",
    });
    expect(tileTells({ on: true, activity: "loading" })).toEqual({
      text: "",
      playbackDescription: "Loading",
    });
    expect(
      tileTells({
        on: true,
        activity: "idle",
        app: { id: "a", name: "Netflix" },
      }),
    ).toEqual({ text: "", playbackDescription: "On · Netflix" });
    expect(tileTells({ on: false, activity: "idle", media: show })).toEqual({
      text: "",
      playbackDescription: "Off",
    });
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
  it("shows the picture of what plays while it plays, on frosted glass like any tile", () => {
    const [tile] = tiles([
      mediaPlayer("box", "Box", "office", {
        on: true,
        activity: "playing",
        media: { ...show, artwork: "a".repeat(64) },
      }),
    ]);
    expect(tile).toMatchObject({
      kind: "media",
      status: "The Long Way Round",
      look: "off",
      on: true,
      media: {
        playing: true,
        showsPicture: true,
        artwork: "a".repeat(64),
        scrollStatus: true,
        playbackDescription: "Playing",
      },
    });
  });

  it("shows the picture while it is paused, and what the device is otherwise", () => {
    const shows = (state: Media["state"]) =>
      tiles([mediaPlayer("box", "Box", "office", state)])[0]?.media
        ?.showsPicture;
    expect(shows({ on: true, activity: "paused", media: show })).toBe(true);
    expect(shows({ on: true, activity: "loading", media: show })).toBe(false);
    expect(shows({ on: true, activity: "idle" })).toBe(false);
    expect(shows({ on: false, activity: "paused" })).toBe(false);
    expect(shows(null)).toBe(false);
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
      media: { playing: false, showsPicture: false },
    });
    expect(offline?.media?.scrollStatus).toBeUndefined();
  });

  it("can be played or paused in its detail where the player and the app take it", () => {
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
