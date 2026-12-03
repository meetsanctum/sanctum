import { describe, expect, it } from "vitest";

import { FakeBox } from "./fake-boxes.js";
import { home, stateOf, timings } from "./homes.js";

// HomePods: added without a code, shown as speakers, with what plays, its
// playback and its volume as a level, from the one player connection a
// HomePod has.

function kitchen() {
  return new FakeBox({
    deviceId: "22:33:44:55:66:77",
    name: "Kitchen",
    model: "AudioAccessory5,1",
    address: "192.168.1.60",
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

  it("goes on playing through the short pause of a new track", async () => {
    const { core, box } = await addedSpeaker();
    box.play({ title: "Go Easy", duration: 200, position: 10 });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    box.play({
      title: "Bad Dreams",
      duration: 185,
      position: 0,
      state: "paused",
    });
    await wait(timings.trackChangeMs / 2);
    expect(stateOf(core, box)).toMatchObject({
      activity: "playing",
      media: { title: "Bad Dreams" },
    });
    box.play({ title: "Bad Dreams", duration: 185, position: 0 });
    await wait(timings.trackChangeMs);
    expect(stateOf(core, box)?.activity).toBe("playing");
  });

  it("leaves out the last track's place and length that a new one first says", async () => {
    const { core, box } = await addedSpeaker();
    const at = Date.now();
    box.play({ title: "Go Easy", duration: 200, position: 70, positionAt: at });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    box.play({
      title: "Smalltown Boy",
      duration: 200,
      position: 70,
      positionAt: at,
    });
    await core.until(
      () => stateOf(core, box)?.media?.title === "Smalltown Boy",
      "the new track",
    );
    expect(stateOf(core, box)?.media).not.toHaveProperty("position");
    expect(stateOf(core, box)?.media).not.toHaveProperty("duration");
    box.play({
      title: "Smalltown Boy",
      duration: 165,
      position: 0,
      positionAt: at,
    });
    await core.until(
      () => stateOf(core, box)?.media?.duration === 165,
      "its own length",
    );
    expect(stateOf(core, box)?.media?.position).toBe(0);
  });

  it("is paused once a new track's pause lasts", async () => {
    const { core, box } = await addedSpeaker();
    box.play({ title: "Go Easy", duration: 200, position: 10 });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    box.play({
      title: "Bad Dreams",
      duration: 185,
      position: 0,
      state: "paused",
    });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
  });

  it("is paused where it was when the pause was heard, not where it last started", async () => {
    const { core, box } = await addedSpeaker();
    const started = Date.now() - 20_000;
    box.play({
      title: "Go Easy",
      duration: 200,
      position: 10,
      positionAt: started,
    });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    // As a HomePod says it: the position from when it last started.
    box.play({
      title: "Go Easy",
      duration: 200,
      position: 10,
      positionAt: started,
      state: "paused",
    });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    const position = stateOf(core, box)?.media?.position ?? 0;
    expect(position).toBeGreaterThanOrEqual(29);
    expect(position).toBeLessThan(35);
  });

  it("plays on from where it paused until it says its new place", async () => {
    const { core, box } = await addedSpeaker();
    const started = Date.now() - 20_000;
    const song = { title: "Go Easy", duration: 200, position: 10 };
    box.play({ ...song, positionAt: started });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    box.play({ ...song, positionAt: started, state: "paused" });
    await core.until(() => stateOf(core, box)?.activity === "paused", "paused");
    const pausedAt = stateOf(core, box)!.media!.position!;
    // Played again, it first says the place from before the pause.
    box.play({ ...song, positionAt: started });
    await core.until(() => stateOf(core, box)?.activity === "playing", "plays");
    expect(stateOf(core, box)?.media?.position).toBe(pausedAt);
    const fresh = Date.now();
    box.play({ ...song, position: 29, positionAt: fresh });
    await core.until(
      () => stateOf(core, box)?.media?.position === 29,
      "its new place",
    );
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
});
