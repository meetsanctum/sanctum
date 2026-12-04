import type { MediaState } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeBox } from "./fake-boxes.js";
import { home, homeWith, stateOf, timings } from "./homes.js";

// HomePods: added without a code, shown as speakers, with what plays, its
// playback and its volume as a level, from the one player connection a
// HomePod has.

function kitchen() {
  return new FakeBox({
    deviceId: "22:33:44:55:66:77",
    name: "Kitchen",
    model: "AudioAccessory5,1",
    address: "192.168.1.60",
    airplayPort: 49500,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

async function addedSpeaker() {
  const box = kitchen();
  const made = await home(box);
  const attempt = await made.core.startAdd(box.key);
  expect(attempt.state).toEqual({ kind: "done" });
  await made.core.until(() => box.players.length === 1, "player open");
  return { ...made, box };
}

describe("a HomePod", () => {
  it("is added without a code, shown as a speaker that plays and has a volume level", async () => {
    const { core, box } = await addedSpeaker();
    expect(box.open).toBe(0);
    expect(box.playersOpened).toBe(1);
    expect(box.playerEndpoints).toMatchObject([
      { address: box.address, airplayPort: box.airplayPort },
    ]);
    expect(core.registered.get(box.key)).toMatchObject({
      name: "Kitchen",
      manufacturer: "Apple",
      model: "HomePod mini",
      type: "media-player",
      shownAs: "speaker",
      capabilities: [
        {
          id: "media",
          kind: "media",
          features: {
            power: false,
            playback: ["play", "pause", "stop", "next", "previous", "seek"],
            volume: "level",
            mute: false,
            leave: true,
          },
        },
      ],
    });
    await core.until(() => stateOf(core, box)?.volume === 40, "volume");
    expect(stateOf(core, box)).toEqual({
      activity: "idle",
      app: null,
      media: null,
      volume: 40,
    });
    expect(core.availability.get(box.key)).toBe("online");
    // Nothing of it is kept: it pairs afresh each time.
    expect(core.secrets.size).toBe(0);
  });

  it("is refused where the Home app doesn't let Sanctum connect, and where it can't be reached", async () => {
    const box = kitchen();
    const { core } = await home(box);
    box.allowsPairing = false;
    expect((await core.startAdd(box.key)).state).toEqual({
      kind: "refused",
      refusal: "speakerAccess",
    });
    box.allowsPairing = true;
    box.reachable = false;
    expect((await core.startAdd(box.key)).state).toEqual({
      kind: "refused",
      refusal: "speakerUnreachable",
    });
    expect(core.registered.size).toBe(0);
  });

  it("closes the setup session when registration fails", async () => {
    const box = kitchen();
    const { core } = await homeWith([box], (ctx) => {
      ctx.devices.register = async () => {
        throw new Error("Registration refused");
      };
    });
    await expect(core.startAdd(box.key)).rejects.toThrow(
      "Registration refused",
    );
    expect(box.playersOpened).toBe(1);
    expect(box.players).toHaveLength(0);
  });

  it("reopens a setup session that closes during registration", async () => {
    const box = kitchen();
    const { core } = await homeWith([box], (ctx) => {
      const register = ctx.devices.register;
      ctx.devices.register = async (input) => {
        expect(box.players).toHaveLength(1);
        box.endSessions();
        box.level = 65;
        return register(input);
      };
    });
    expect((await core.startAdd(box.key)).state).toEqual({ kind: "done" });
    await core.until(() => stateOf(core, box)?.volume === 65, "fresh volume");
    expect(box.playersOpened).toBe(2);
    expect(box.players).toHaveLength(1);
    expect(core.availability.get(box.key)).toBe("online");
  });

  it("sends Play where the player already says it plays", async () => {
    // The library reports a short pause as a skip passes through it as
    // playing, so Play is sent unless the app that plays doesn't take it.
    const { core, box } = await addedSpeaker();
    box.play({ title: "Hiding In The Blue" });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await core.command(box.key, "media", "media", { activity: "playing" });
    expect(box.sent).toEqual(["play"]);

    box.takes.set("play", "no");
    await core.command(box.key, "media", "media", { activity: "playing" });
    expect(box.sent).toEqual(["play"]);
  });

  it("plays, pauses, skips and sets its volume", async () => {
    const { core, box } = await addedSpeaker();
    box.play({
      title: "Hiding In The Blue",
      app: { id: "music", name: "Music" },
    });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await core.command(box.key, "media", "media", { activity: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    await core.command(box.key, "media", "media", { playback: "next" });
    await core.command(box.key, "media", "media", { volume: 70 });
    await core.until(() => stateOf(core, box)?.volume === 70, "louder");
    expect(box.sent).toEqual(["pause", "next", "volume 70"]);
  });

  it("keeps its AirPlay session while paused and leaves it out once it leaves", async () => {
    const { core, box } = await addedSpeaker();
    box.play({ title: "Hiding In The Blue" });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    expect(stateOf(core, box)).not.toHaveProperty("group");

    box.setGroup("8E3A0C1F-group");
    await core.until(
      () => stateOf(core, box)?.group === "8E3A0C1F-group",
      "its session",
    );
    await core.command(box.key, "media", "media", { activity: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    expect(stateOf(core, box)?.group).toBe("8E3A0C1F-group");

    box.setGroup(null);
    await core.until(
      () => stateOf(core, box)?.group === undefined,
      "out of its session",
    );
    expect(stateOf(core, box)?.activity).toBe("paused");
    expect(stateOf(core, box)).not.toHaveProperty("group");
  });

  it("registers again, able to leave its AirPlay session, where it was added before it could", async () => {
    const { core, box } = await addedSpeaker();
    const features = () =>
      core.registered.get(box.key)!.capabilities[0]!.features as {
        leave?: boolean;
      };
    await core.stop();
    delete features().leave;
    await core.start();
    await core.discovered({ found: box.sightings(), lost: [] });
    await core.until(() => features().leave === true, "able to leave");
  });

  it("leaves its AirPlay session alone, and refuses where it is in none", async () => {
    const { core, box } = await addedSpeaker();
    box.play({ title: "Hiding In The Blue" });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await expect(
      core.command(box.key, "media", "media", { leave: true }),
    ).rejects.toMatchObject({ name: "ActionError", code: "conflict" });
    expect(box.sent).toEqual([]);

    box.setGroup("8E3A0C1F-group");
    await core.until(
      () => stateOf(core, box)?.group === "8E3A0C1F-group",
      "its session",
    );
    await core.command(box.key, "media", "media", { leave: true });
    expect(box.sent).toEqual(["leave group"]);
  });

  it("reports the AirPlay session of the track whose artwork it uploads", async () => {
    const box = kitchen();
    box.picture = {
      type: "image/png",
      // A transparent pixel.
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=",
        "base64",
      ),
    };
    const { core } = await homeWith([box], (ctx) => {
      const put = ctx.blobs.put;
      ctx.blobs.put = async (picture) => {
        const stored = await put(picture);
        box.setGroup("second-session");
        box.play({ title: "Second", artwork: false });
        return stored;
      };
    });
    const attempt = await core.startAdd(box.key);
    expect(attempt.state).toEqual({ kind: "done" });
    box.setGroup("first-session");
    box.play({ title: "First", artwork: true });
    await core.until(
      () => stateOf(core, box)?.media?.title === "Second",
      "the next track",
    );

    const reports = core.reports
      .map(({ states }) => states.media as MediaState | undefined)
      .filter((state) => state?.media?.title);
    expect(reports).toMatchObject([
      {
        media: { title: "First", artwork: expect.any(String) },
        group: "first-session",
      },
      { media: { title: "Second" }, group: "second-session" },
    ]);
  });

  it("reports the current rounded volume again when asked to set it", async () => {
    const { core, box } = await addedSpeaker();
    box.level = 40.2;
    await core.until(() => stateOf(core, box)?.volume === 40, "volume");
    const from = core.reports.length;
    await core.command(box.key, "media", "media", { volume: 40 });
    await core.until(
      () =>
        core.reports
          .slice(from)
          .some((report) => report.states.media?.volume === 40),
      "fresh volume",
    );
    expect(box.sent).toEqual([]);
  });

  it("refuses turning it on or off, and volume steps", async () => {
    const { core, box } = await addedSpeaker();
    await expect(
      core.command(box.key, "media", "media", { on: false }),
    ).rejects.toThrow();
    await expect(
      core.command(box.key, "media", "media", { volumeStep: "up" }),
    ).rejects.toThrow();
    expect(box.sent).toEqual([]);
  });

  it("shows no place or length for a live station's songs, whose time counts the stream", async () => {
    const { core, box } = await addedSpeaker();
    const started = Date.now() - 150_000;
    // As a HomePod mini said it: each song of the station with no length,
    // at the place the stream has reached since it started.
    const station = {
      app: { id: "com.apple.Music", name: "Music" },
      live: true,
      position: 0,
      positionAt: started,
    };
    box.play({ ...station, title: "Good By Now" });
    await core.until(
      () => stateOf(core, box)?.media?.title === "Good By Now",
      "the station's song",
    );
    expect(stateOf(core, box)?.media).not.toHaveProperty("position");
    box.play({
      ...station,
      title: "If I Didn't Know You",
      position: 150,
      positionAt: Date.now(),
    });
    await core.until(
      () => stateOf(core, box)?.media?.title === "If I Didn't Know You",
      "the next song",
    );
    expect(stateOf(core, box)?.activity).toBe("playing");
    expect(stateOf(core, box)?.media?.live).toBe(true);
    expect(stateOf(core, box)?.media).not.toHaveProperty("position");
    expect(stateOf(core, box)?.media).not.toHaveProperty("duration");
    // An album's song after the station has its own place again.
    box.play({
      title: "Go Easy",
      duration: 200,
      position: 0,
      positionAt: Date.now(),
    });
    await core.until(
      () => stateOf(core, box)?.media?.duration === 200,
      "the album's song",
    );
    expect(stateOf(core, box)?.media?.position).toBe(0);
    expect(stateOf(core, box)?.media).not.toHaveProperty("live");
  });

  it.each([
    { artwork: true, requests: 1 },
    { artwork: false, requests: 0 },
  ])(
    "names the cover's address without a picture when artwork availability is $artwork",
    async ({ artwork, requests }) => {
      const { core, box } = await addedSpeaker();
      const cover =
        "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/f3/da/6f/f3da6f88-067f-4299-8476-f28e7a11797d/715187894525.png/{w}x{h}{c}.{f}";
      box.play({ title: "Sunrise", artwork, artworkId: cover });
      await core.until(
        () => stateOf(core, box)?.media?.artworkKey === cover,
        "the cover's address",
      );
      expect(stateOf(core, box)?.media).not.toHaveProperty("artwork");
      expect(box.pictures).toBe(requests);
    },
  );

  it("reports a new track at the artwork deadline despite other updates", async () => {
    vi.useFakeTimers();
    const { core, box } = await addedSpeaker();
    box.play({ title: "First", artwork: false });
    await vi.advanceTimersByTimeAsync(timings.gatherMs);
    expect(stateOf(core, box)?.media?.title).toBe("First");
    let finishPicture!: () => void;
    box.pictureHold = new Promise<void>((resolve) => {
      finishPicture = resolve;
    });
    try {
      box.play({ title: "Second", artwork: true });
      await vi.advanceTimersByTimeAsync(timings.gatherMs);
      expect(box.pictures).toBe(1);
      await vi.advanceTimersByTimeAsync(10);
      await box.players[0]!.setVolume(65);
      await vi.advanceTimersByTimeAsync(timings.pictureWaitMs - 10);
      expect(stateOf(core, box)?.media?.title).toBe("First");
      await vi.advanceTimersByTimeAsync(timings.gatherMs);
      expect(stateOf(core, box)).toMatchObject({
        activity: "playing",
        media: { title: "Second" },
        volume: 65,
      });
    } finally {
      finishPicture();
    }
  });

  it("uses the new position when seeking while paused", async () => {
    const { core, box } = await addedSpeaker();
    const started = Date.now() - 20_000;
    const song = { title: "Go Easy", duration: 200 };
    box.play({ ...song, position: 10, positionAt: started });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    box.play({ ...song, position: 10, positionAt: started, state: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    await core.command(box.key, "media", "media", { position: 90 });
    box.play({
      ...song,
      position: 90,
      positionAt: Date.now(),
      state: "paused",
    });
    await core.until(() => stateOf(core, box)?.media?.position === 90, "seek");
    expect(stateOf(core, box)?.activity).toBe("paused");
  });

  it("retries a failed availability report without reopening the player", async () => {
    const box = kitchen();
    let reports = 0;
    const { core } = await homeWith([box], (ctx) => {
      const report = ctx.devices.report;
      ctx.devices.report = async (input) => {
        if (input.availability === "online" && ++reports === 1)
          throw new Error("Report failed");
        return report(input);
      };
    });
    expect((await core.startAdd(box.key)).state).toEqual({ kind: "done" });
    await core.until(() => stateOf(core, box)?.volume === 40, "volume");
    await core.until(
      () => core.availability.get(box.key) === "online",
      "online",
    );
    expect(reports).toBe(2);
    expect(box.playersOpened).toBe(1);
  });

  it("keeps the last track until the disconnect hold expires", async () => {
    vi.useFakeTimers();
    const { core, box } = await addedSpeaker();
    box.play({ title: "Current track" });
    await vi.advanceTimersByTimeAsync(timings.gatherMs);
    expect(stateOf(core, box)?.activity).toBe("playing");
    box.reachable = false;
    box.endSessions();
    await vi.advanceTimersByTimeAsync(timings.holdMs - 1);
    expect(stateOf(core, box)).toMatchObject({
      activity: "playing",
      media: { title: "Current track" },
    });
    await vi.advanceTimersByTimeAsync(1 + timings.gatherMs);
    expect(stateOf(core, box)).toEqual({
      activity: "idle",
      app: null,
      media: null,
    });
  });

  it("goes offline while it can't be reached, and comes back by itself", async () => {
    const { core, box } = await addedSpeaker();
    box.reachable = false;
    box.endSessions();
    await core.until(
      () => core.availability.get(box.key) === "offline",
      "offline",
    );
    box.reachable = true;
    await core.until(() => core.availability.get(box.key) === "online", "back");
    expect(box.players).toHaveLength(1);
  });

  it("has no pairing to repair", async () => {
    const { core, box } = await addedSpeaker();
    await expect(core.startRepair(box.key)).rejects.toThrow();
  });

  it("connects again after a restart, once it's seen", async () => {
    const { core, box } = await addedSpeaker();
    await core.stop();
    await core.start();
    await core.discovered({ found: box.sightings(), lost: [] });
    await core.until(() => box.players.length === 1, "player open again");
    await core.until(() => stateOf(core, box)?.volume === 40, "reported");
  });

  it("follows it to a new address the network announces", async () => {
    const { core, box } = await addedSpeaker();
    const [sighting] = box.sightings();
    await core.discovered({
      found: [{ ...sighting!, addresses: ["192.168.1.61"] }],
      lost: [],
    });
    await core.until(
      () => box.playerEndpoints.at(-1)?.address === "192.168.1.61",
      "player at the new address",
    );
  });

  it("clears stale playback after a restart until it's seen", async () => {
    const { core, box } = await addedSpeaker();
    box.play({ title: "Before restart" });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    await core.stop();
    await core.start();
    await core.until(
      () => core.availability.get(box.key) === "offline",
      "offline",
    );
    await core.until(() => stateOf(core, box)?.activity === "idle", "idle");
    expect(stateOf(core, box)?.media).toBeNull();
    expect(box.playerAttempts).toBe(1);
  });
});
