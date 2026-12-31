import {
  maxBlobBytes,
  type AppContext,
  type MediaState,
} from "@meetsanctum/app-sdk";
import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { Picture } from "@meetsanctum/apple-home-connect";
import type { FakeBox } from "./fake-boxes.js";
import {
  added,
  gym,
  homeWith,
  livingRoom,
  onNetwork,
  stateOf,
  timings,
} from "./homes.js";

// What an added Apple TV plays, its picture and playback, through its
// player connection, against fake boxes.

const appleEpochMs = Date.UTC(2001, 0, 1);

/** A JPEG's header, 600 × 338, told apart by its last byte. */
function jpeg(mark: number): Picture {
  const data = Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    0x01,
    0x52,
    0x02,
    0x58,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9,
    mark,
  ]);
  return { type: "image/jpeg", data };
}

const hashOf = (picture: Picture) =>
  createHash("sha256").update(picture.data).digest("hex");

const film = {
  app: { id: "com.apple.TVWatchList", name: "TV" },
  title: "Comeback: Season 2",
  kind: "video" as const,
  duration: 135,
  position: 59.8,
  positionAt: appleEpochMs + 817_214_933_605,
  artwork: true,
};

const cover =
  "https://is1-ssl.mzstatic.com/image/thumb/Video126/v4/ab/cd/ef/abcdef01-2345-6789-abcd-ef0123456789/cover.jpg/{w}x{h}{c}.{f}";

async function playing(box: FakeBox, more?: Partial<typeof timings>) {
  const made = await homeWith([box], undefined, more);
  await added(made.core, box);
  await made.core.until(() => box.players.length === 1, "player open");
  return made;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("what plays", () => {
  it("names the cover's address beside its picture", async () => {
    const box = livingRoom();
    box.picture = jpeg(2);
    const { core } = await playing(box);
    box.play({ ...film, title: "With a cover", artworkId: cover });
    await core.until(
      () => stateOf(core, box)?.media?.artwork !== undefined,
      "the cover",
    );
    expect(stateOf(core, box)?.media).toMatchObject({
      title: "With a cover",
      artworkKey: cover,
      artwork: hashOf(box.picture),
    });
  });

  it.each([
    ["a bare ID", "original"],
    ["a query string", `${cover}?token=private`],
    [
      "another host",
      cover.replace("is1-ssl.mzstatic.com", "images.example.com"),
    ],
    ["a private path", cover.replace("/image/thumb/", "/private/token/")],
  ])("reports playback without an artwork key for %s", async (_, artworkId) => {
    const box = livingRoom();
    box.picture = jpeg(2);
    const { core } = await playing(box);
    box.play({ ...film, artworkId });
    await core.until(
      () => stateOf(core, box)?.media?.title === film.title,
      "the playing item",
    );
    expect(stateOf(core, box)?.media).not.toHaveProperty("artworkKey");
  });

  it("reports the item, its app and where it is", async () => {
    const box = livingRoom();
    box.picture = jpeg(1);
    const { core } = await playing(box);
    box.play(film);
    await core.until(
      () => stateOf(core, box)?.media?.artwork !== undefined,
      "said",
    );
    expect(stateOf(core, box)).toEqual({
      on: true,
      activity: "playing",
      app: { id: "com.apple.TVWatchList", name: "TV" },
      media: {
        title: "Comeback: Season 2",
        type: "video",
        duration: 135,
        position: 59.8,
        positionAt: new Date(film.positionAt).toISOString(),
        artwork: hashOf(box.picture),
      },
    });
    expect(core.blobs.has(hashOf(box.picture))).toBe(true);
  });

  it("reports artwork for a live item without text metadata", async () => {
    const box = livingRoom();
    box.picture = jpeg(1);
    const { core } = await playing(box);
    const artwork = hashOf(box.picture);
    box.play({ live: true, position: 150, artwork: true });
    await core.until(
      () => stateOf(core, box)?.media?.artwork === artwork,
      "artwork",
    );
    expect(stateOf(core, box)?.media).toEqual({ live: true, artwork });
    expect(core.blobs.has(artwork)).toBe(true);
  });

  it("tells music and episodes, and leaves out words past the limits", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({
      app: { id: "com.apple.Music", name: "Music" },
      title: "x".repeat(300),
      artist: "  ",
      kind: "music",
      // The network carries whole seasons only.
      ...(!onNetwork && { season: 2.5 }),
    });
    // Once its player is open the app says that nothing plays, media null.
    await core.until(() => stateOf(core, box)?.media != null, "music");
    expect(stateOf(core, box)?.media).toEqual({
      title: "x".repeat(256),
      type: "music",
    });
    box.play({
      app: { id: "com.apple.TVWatchList", name: "TV" },
      title: "Pilot",
      series: "Severance",
      season: 1,
      episode: 1,
      kind: "video",
    });
    await core.until(
      () => stateOf(core, box)?.media?.type === "episode",
      "episode",
    );
    expect(stateOf(core, box)?.media).toMatchObject({
      series: "Severance",
      season: 1,
      episode: 1,
    });
  });

  it("says an app that plays without words, as Netflix does", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ app: { id: "com.netflix.Netflix", name: "Netflix" } });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    expect(stateOf(core, box)).toEqual({
      on: true,
      activity: "playing",
      app: { id: "com.netflix.Netflix", name: "Netflix" },
      media: null,
    });
  });

  it("reports position without a timestamp", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false, positionAt: undefined, position: 150 });
    await core.until(
      () => stateOf(core, box)?.media?.position === 135,
      "position",
    );
    expect(stateOf(core, box)?.media?.positionAt).toBeUndefined();
  });

  it("takes stopped as idle and keeps a paused item paused during a seek", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false, state: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    box.play({ ...film, artwork: false, state: "seeking", position: 80 });
    await core.until(() => stateOf(core, box)?.media?.position === 80, "seek");
    expect(stateOf(core, box)?.activity).toBe("paused");
    box.play({ ...film, artwork: false, state: "stopped" });
    await core.until(() => stateOf(core, box)?.activity === "idle", "idle");
    expect(stateOf(core, box)).toMatchObject({ app: null, media: null });
  });
});

describe("pictures", () => {
  it("reports the controls for the item whose artwork it uploads", async () => {
    const box = livingRoom();
    box.picture = jpeg(1);
    const nextApp = { id: "com.example.video", name: "Video" };
    const onStart = (ctx: AppContext) => {
      const put = ctx.blobs.put;
      ctx.blobs.put = async (picture) => {
        const stored = await put(picture);
        box.play({ app: nextApp, artwork: false });
        box.setTakes({ play: "no" });
        return stored;
      };
    };
    const { core } = await homeWith([box], onStart, { pictureWaitMs: 10_000 });
    await added(core, box);
    await core.until(() => box.players.length === 1, "player open");
    box.setTakes({ pause: "no" });
    box.play(film);
    await core.until(
      () => stateOf(core, box)?.app?.id === nextApp.id,
      "next app",
    );

    const withPicture = core.reports.find(
      ({ states }) => (states.media as MediaState | undefined)?.media?.artwork,
    )?.states.media;
    expect(withPicture).toMatchObject({
      app: film.app,
      takes: ["play", "stop", "next", "previous", "seek"],
    });
    expect(stateOf(core, box)?.takes).toEqual([
      "pause",
      "stop",
      "next",
      "previous",
      "seek",
    ]);
  });

  it("waits a little for a new item's picture, and fetches it once", async () => {
    const box = livingRoom();
    box.picture = jpeg(2);
    let release!: () => void;
    box.pictureHold = new Promise((resolve) => (release = resolve));
    const { core } = await playing(box, { pictureWaitMs: 10_000 });
    const said = () =>
      core.reports.flatMap(({ states }) => {
        const { media } = (states.media ?? {}) as Partial<MediaState>;
        return media ? [media] : [];
      });
    box.play(film);
    await core.until(() => box.pictures === 1, "picture requested");
    // Nothing of the film yet: it waits for the picture.
    expect(said()).toEqual([]);
    release();
    await core.until(
      () => stateOf(core, box)?.media?.artwork === hashOf(box.picture!),
      "with its picture",
    );
    expect(said()[0]).toMatchObject({ artwork: hashOf(box.picture) });
    box.play({ ...film, state: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    expect(box.pictures).toBe(1);
  });

  it("leaves out a picture too big to keep", async () => {
    const box = livingRoom();
    box.picture = {
      type: "image/jpeg",
      data: new Uint8Array(maxBlobBytes + 1),
    };
    const put = vi.fn<AppContext["blobs"]["put"]>();
    const { core } = await homeWith([box], (ctx) => {
      put.mockImplementation(ctx.blobs.put);
      ctx.blobs.put = put;
    });
    await added(core, box);
    box.play(film);
    await core.until(() => box.pictures === 1, "picture requested");
    await core.until(
      () => stateOf(core, box)?.media?.title === film.title,
      "the item",
    );
    expect(stateOf(core, box)?.media).not.toHaveProperty("artwork");
    expect(put).not.toHaveBeenCalled();
    expect(core.blobs.size).toBe(0);
  });

  it("reports a new item when its picture takes longer than the wait", async () => {
    const box = livingRoom();
    box.picture = jpeg(3);
    let release!: () => void;
    box.pictureHold = new Promise((resolve) => (release = resolve));
    const { core } = await playing(box);
    box.play(film);
    try {
      await core.until(
        () => stateOf(core, box)?.media?.title === film.title,
        "title without picture",
      );
      expect(box.pictures).toBe(1);
      expect(stateOf(core, box)?.media?.artwork).toBeUndefined();
    } finally {
      release();
    }
    await core.until(
      () => stateOf(core, box)?.media?.artwork === hashOf(box.picture!),
      "picture",
    );
  });

  it("goes without a picture where the item has none", async () => {
    const box = livingRoom();
    box.picture = jpeg(3);
    const { core } = await playing(box);
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.media != null, "said");
    expect(stateOf(core, box)?.media?.artwork).toBeUndefined();
    expect(box.pictures).toBe(0);
  });

  it("drops a picture that comes after the item changed", async () => {
    const box = livingRoom();
    box.picture = jpeg(4);
    let release!: () => void;
    box.pictureHold = new Promise((resolve) => (release = resolve));
    const { core } = await playing(box);
    box.play(film);
    await core.until(() => box.pictures === 1, "first picture requested");
    box.play({ ...film, title: "Family: Season 1", artwork: false });
    release();
    await core.until(
      () => stateOf(core, box)?.media?.title === "Family: Season 1",
      "the next item",
    );
    expect(stateOf(core, box)?.media?.artwork).toBeUndefined();
    expect(core.blobs.size).toBe(0);
    box.picture = jpeg(6);
    box.pictureHold = null;
    box.play(film);
    await core.until(
      () => stateOf(core, box)?.media?.artwork === hashOf(box.picture!),
      "fresh picture when the first item returns",
    );
    expect(box.pictures).toBe(2);
  });

  it("fetches an evicted picture again and distinguishes items by ID", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    for (let i = 0; i < 9; i++) {
      box.picture = jpeg(i);
      const hash = hashOf(box.picture);
      box.play({ ...film, contentId: String(i) });
      await core.until(
        () => stateOf(core, box)?.media?.artwork === hash,
        `picture ${i}`,
      );
    }
    box.picture = jpeg(0);
    const hash = hashOf(box.picture);
    box.play({ ...film, contentId: "0" });
    await core.until(
      () => stateOf(core, box)?.media?.artwork === hash,
      "evicted picture again",
    );
    expect(box.pictures).toBe(10);
  });

  it("puts a picture again for an item that comes back", async () => {
    const box = livingRoom();
    box.picture = jpeg(5);
    const { core } = await playing(box);
    box.play(film);
    const hash = hashOf(box.picture);
    await core.until(() => stateOf(core, box)?.media?.artwork === hash, "A");
    box.play({ ...film, title: "Family: Season 1", artwork: false });
    await core.until(
      () => stateOf(core, box)?.media?.title === "Family: Season 1",
      "B",
    );
    // The core lets it go once nothing names it.
    core.blobs.delete(hash);
    box.play(film);
    await core.until(
      () => stateOf(core, box)?.media?.artwork === hash,
      "A again",
    );
    expect(core.blobs.has(hash)).toBe(true);
    expect(box.pictures).toBe(1);
  });
});

describe("playback", () => {
  it("sends playback, and nothing for play while it plays", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    const send = (command: Record<string, unknown>) =>
      core.command(box.key, "media", "media", command as never);
    const from = core.reports.length;
    await send({ activity: "playing" });
    await core.until(
      () =>
        core.reports
          .slice(from)
          .some((r) => r.states.media?.activity === "playing"),
      "fresh confirmation of play",
    );
    await send({ activity: "paused" });
    await send({ activity: "playing" });
    await send({ position: 30 });
    await send({ playback: "next" });
    await send({ playback: "previous" });
    await send({ playback: "stop" });
    expect(box.sent).toEqual([
      "pause",
      "play",
      "seek 30",
      "next",
      "previous",
      "stop",
    ]);
  });

  it("refuses what the playing app doesn't take now", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.takes.set("seek", "no");
    box.takes.set("next", "unknown");
    box.play({ app: { id: "com.netflix.Netflix", name: "Netflix" } });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await expect(
      core.command(box.key, "media", "media", { position: 30 }),
    ).rejects.toMatchObject({ name: "ActionError", code: "conflict" });
    // Where it hasn't said, it's sent.
    await core.command(box.key, "media", "media", { playback: "next" });
    expect(box.sent).toEqual(["next"]);
  });

  it("says what the playing app takes now, and again when it changes", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ app: { id: "com.netflix.Netflix", name: "Netflix" } });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    // Taking every command, it says nothing.
    expect(stateOf(core, box)).not.toHaveProperty("takes");

    box.setTakes({ stop: "no", next: "no", previous: "no", seek: "unknown" });
    await core.until(
      () => stateOf(core, box)?.takes !== undefined,
      "what Netflix takes",
    );
    expect(stateOf(core, box)?.takes).toEqual(["play", "pause", "seek"]);

    box.setTakes({});
    await core.until(
      () => stateOf(core, box)?.takes === undefined,
      "takes every command again",
    );
  });
});

describe("sleep and wake", () => {
  it("reports power again when an off command leaves the TV off", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    const off = () => core.command(box.key, "media", "media", { on: false });
    await off();
    await core.until(() => stateOf(core, box)?.on === false, "off");
    const from = core.reports.length;
    await off();
    await core.until(
      () => core.reports.slice(from).some((r) => r.states.media?.on === false),
      "fresh confirmation of power",
    );
  });

  it("rests the player while the TV sleeps and opens a new one on a wake", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await core.command(box.key, "media", "media", { on: false });
    await core.until(() => stateOf(core, box)?.on === false, "off");
    expect(stateOf(core, box)).toEqual({
      on: false,
      activity: "idle",
      app: null,
      media: null,
    });
    await core.until(() => box.players.length === 0, "player closed");
    const opened = box.playersOpened;
    await core.command(box.key, "media", "media", { on: true });
    await core.until(() => box.players.length === 1, "a new player");
    expect(box.playersOpened).toBe(opened + 1);
  });

  it("opens the player once Companion says something plays", async () => {
    const box = gym();
    box.tellsPower = false;
    const { core } = await playing(box);
    box.setPower(false);
    await core.until(() => stateOf(core, box)?.on === false, "off");
    await core.until(() => box.players.length === 0, "player closed");
    // Woken by its own remote, to a film.
    box.on = true;
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    expect(stateOf(core, box)?.on).toBe(true);
  });

  it("checks for a remote wake signalled during the sleep window", async () => {
    const box = gym();
    box.tellsPower = false;
    const { core } = await playing(box);
    await core.command(box.key, "media", "media", { on: false });
    box.on = true;
    box.play({ ...film, artwork: false });
    await core.until(() => box.players.length === 0, "player closed");
    await core.until(
      () => stateOf(core, box)?.activity === "playing",
      "remote wake",
    );
    expect(stateOf(core, box)?.on).toBe(true);
  });

  it("rests the player when its session signals sleep", async () => {
    const box = gym();
    box.tellsPower = false;
    const { core } = await playing(box);
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    const attempts = box.playerAttempts;
    box.on = false;
    box.endSessions("sleep");
    await core.until(() => stateOf(core, box)?.on === false, "off");
    expect(stateOf(core, box)?.activity).toBe("idle");
    expect(box.playerAttempts).toBe(attempts);
  });

  it("keeps a sleeping TV off while Companion still offers its paused item", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false, state: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    await core.command(box.key, "media", "media", { on: false });
    // tvOS keeps a paused item's controls on Companion while it sleeps.
    box.playing = { ...box.playing, state: "paused" };
    await core.stop();
    const from = core.reports.length;
    await core.start();
    await core.discovered({ found: box.sightings(), lost: [] });
    await core.until(
      () => core.reports.slice(from).some((r) => r.availability === "online"),
      "connected again",
    );
    await core.until(() => stateOf(core, box)?.on === false, "off");
    await wait(timings.wakeMs * 2);
    expect(stateOf(core, box)?.on).toBe(false);
    await core.until(() => box.players.length === 0, "player closed");
  });

  it("doesn't take the player's off in the seconds after a wake", async () => {
    const box = livingRoom();
    box.tellsPower = false;
    const { core } = await playing(box, { wakeMs: 10_000 });
    await core.command(box.key, "media", "media", { on: false });
    await core.until(() => stateOf(core, box)?.on === false, "off");
    await core.command(box.key, "media", "media", { on: true });
    // The TV still says off as the player opens, as both TVs do.
    box.on = false;
    await core.until(() => box.players.length === 1, "player open");
    await wait(20);
    expect(stateOf(core, box)?.on).toBe(true);
    box.setPower(true);
  });
});

describe("drops and restarts", () => {
  // Its clock is a pretend one, which sockets don't keep to.
  it.skipIf(onNetwork)(
    "ends a dropped player's hold while its new item's picture is still missing",
    async () => {
      vi.useFakeTimers();
      const box = livingRoom();
      const { core } = await playing(box);
      let release!: () => void;
      box.pictureHold = new Promise((resolve) => (release = resolve));
      try {
        box.play({ ...film, artwork: false });
        await vi.advanceTimersByTimeAsync(timings.gatherMs);
        expect(stateOf(core, box)?.media?.title).toBe(film.title);

        box.play({ ...film, title: "Family: Season 1" });
        await vi.advanceTimersByTimeAsync(timings.gatherMs);
        expect(box.pictures).toBe(1);
        expect(stateOf(core, box)?.media?.title).toBe(film.title);
        box.playerReachable = false;
        box.endSessions();

        await vi.advanceTimersByTimeAsync(timings.holdMs - 1);
        expect(stateOf(core, box)).toMatchObject({
          activity: "playing",
          media: { title: film.title },
        });
        await vi.advanceTimersByTimeAsync(1 + timings.gatherMs);
        expect(stateOf(core, box)).toMatchObject({
          activity: "idle",
          app: null,
          media: null,
        });
      } finally {
        release();
        await core.stop();
        vi.useRealTimers();
      }
    },
  );

  it("holds what plays while the player is tried again", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    const dropped = performance.now();
    box.playerReachable = false;
    box.endSessions();
    await core.until(() => stateOf(core, box)?.activity === "idle", "idle");
    // The app hears of the drop after that, and its clock counts whole ms.
    expect(performance.now() - dropped).toBeGreaterThan(timings.holdMs - 2);
    box.playerReachable = true;
    await core.until(() => stateOf(core, box)?.activity === "playing", "back");
  });

  it("says nothing of what plays until the player has spoken after a restart", async () => {
    const box = livingRoom();
    const { core } = await playing(box, { settleMs: 10_000 });
    box.play({ ...film, artwork: false });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await core.stop();
    const from = core.reports.length;
    const attempts = box.playerAttempts;
    let release!: () => void;
    box.playerHold = new Promise((resolve) => (release = resolve));
    await core.start();
    await core.discovered({ found: box.sightings(), lost: [] });
    try {
      await core.until(
        () =>
          core.reports.slice(from).some((r) => r.availability === "online") &&
          box.playerAttempts > attempts,
        "Companion connected and player opening",
      );
      await wait(30);
      expect(core.reports.slice(from).some((r) => r.states.media)).toBe(false);
    } finally {
      release();
    }
    await core.until(
      () =>
        core.reports
          .slice(from)
          .some((r) => r.states.media?.activity === "playing"),
      "fresh playing report",
    );
    expect(
      core.reports.slice(from).some((r) => r.states.media?.activity === "idle"),
    ).toBe(false);
  });

  it("gives a TV added without playback its playback words on start", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    const playback = () => {
      const media = core.devices()[0]?.capabilities[0];
      return media?.kind === "media" ? media.features.playback : undefined;
    };
    await core.stop();
    const device = core.devices()[0]!;
    const media = device.capabilities[0]!;
    if (media.kind === "media") media.features.playback = [];
    expect(playback()).toEqual([]);
    await core.start();
    await core.discovered({ found: box.sightings(), lost: [] });
    await core.until(() => playback()?.length === 6, "playback words");
  });

  it("reports and clears an AirPlay-only pairing problem", async () => {
    const box = livingRoom();
    const { core } = await playing(box);
    const companion = box.links[0];
    const known = box.known.get("airplay")!;
    const keys = [...known];
    known.clear();
    box.endSessions();
    await core.until(
      () => core.problems.get(box.key)?.id === "pairingLost",
      "pairing lost",
    );
    for (const key of keys) known.add(key);
    await core.until(() => box.players.length === 1, "player reopened");
    await core.until(() => !core.problems.has(box.key), "pairing restored");
    expect(box.links).toEqual([companion]);
  });
});
