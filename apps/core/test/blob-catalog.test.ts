import {
  blobKeptMs,
  maxAppBlobBytes,
  maxBlobBytes,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, onTestFinished } from "vitest";

import { createBlobs } from "../src/blobs/blobs.js";
import { lampsCore, openLive, settled } from "./devices-support.js";
import { post, testCore } from "./support.js";

// The pictures' catalog: players that name the same picture address share
// the picture one of them handed over.

const cover = "https://images.example.com/cover/{w}x{h}.jpg";
const otherCover = "https://images.example.com/other/{w}x{h}.jpg";
const lamps = "test.lamps";
const other = "sanctum.other";

// Bytes that begin as a 1 by 1 PNG does, which is all the core reads of
// them; what follows tells one from another.
const png = (...rest: number[]) =>
  Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...[0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1],
    ...[8, 2, 0, 0, 0, 0, 0, 0, 0],
    ...[0, 0, 0, rest.length, 0x49, 0x44, 0x41, 0x54],
    ...rest,
    0,
    0,
    0,
    0,
  ]);

type Home = Awaited<ReturnType<typeof lampsCore>>["core"];

// A media player of a driver's, registered as its driver would.
function player(core: Home, driver: string, key: string) {
  return core.devices.register(driver, {
    key,
    name: key,
    type: "media-player",
    capabilities: [{ kind: "media", id: "playback" }],
  }).id;
}

// A player's report of what plays: the key and, where given, its picture.
function plays(
  core: Home,
  driver: string,
  key: string,
  media: { artworkKey?: string; artwork?: string } | null,
) {
  core.devices.report(driver, {
    key,
    availability: "online",
    states: {
      playback: media
        ? { activity: "playing", media: { title: "Sunrise", ...media } }
        : { activity: "idle" },
    },
  });
}

// The picture a player's stored state names, if any.
function shown(core: Home, id: string) {
  const observed = core.devices.get(id)?.capabilities[0]?.observed as
    { media?: { artwork?: string } } | null | undefined;
  return observed?.media?.artwork;
}

async function twoPlayers() {
  const { core, maya } = await lampsCore({ origin: "official" });
  return {
    core,
    maya,
    mini: player(core, lamps, "mini"),
    big: player(core, lamps, "big"),
  };
}

describe("a picture's address", () => {
  it("fills a player that names it with the picture another player handed over", async () => {
    const { core, mini, big } = await twoPlayers();
    const hash = core.blobs.put(lamps, "image/png", png(1));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBe(hash);
  });

  it("fills a player waiting for it once another player brings the picture", async () => {
    const { core, maya, mini, big } = await twoPlayers();
    plays(core, lamps, "big", { artworkKey: cover });
    expect(shown(core, big)).toBeUndefined();
    const seenBefore = core.devices.get(big)?.lastSeenAt;
    const live = await openLive(core, maya.token);
    onTestFinished(() => live.socket.close());

    core.advance(5_000);
    const hash = core.blobs.put(lamps, "image/png", png(2));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBe(hash);
    // Filling it isn't the big one answering.
    expect(core.devices.get(big)?.lastSeenAt).toBe(seenBefore);
    // Clients that show the big one hear of its picture.
    await settled();
    expect(live.messages).toContainEqual({
      type: "device",
      id: big,
      device: expect.objectContaining({
        capabilities: [
          expect.objectContaining({
            id: "playback",
            state: expect.objectContaining({
              media: { title: "Sunrise", artworkKey: cover, artwork: hash },
            }),
          }),
        ],
      }),
    });
  });

  it("keeps the filled picture when another waiting player goes idle", async () => {
    const { core, big } = await twoPlayers();
    player(core, lamps, "third");
    plays(core, lamps, "big", { artworkKey: cover });
    plays(core, lamps, "third", { artworkKey: cover });
    plays(core, lamps, "third", null);

    const hash = core.blobs.put(lamps, "image/png", png(2));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    plays(core, lamps, "mini", null);
    core.advance(2 * blobKeptMs);
    core.blobs.sweep();

    expect(shown(core, big)).toBe(hash);
    expect(core.blobs.get(hash)).not.toBeNull();
  });

  it("lets a driver whose players name only addresses be removed", async () => {
    const { core, maya, mini, big } = await twoPlayers();
    plays(core, lamps, "mini", { artworkKey: cover });
    plays(core, lamps, "big", { artworkKey: otherCover });
    expect(core.apps.isRunning(lamps)).toBe(true);

    const removed = await post(core, `/api/apps/${lamps}/remove`, {}, maya);

    expect(removed.statusCode).toBe(200);
    expect(core.apps.isRunning(lamps)).toBe(false);
    expect(core.devices.get(mini)).toBeNull();
    expect(core.devices.get(big)).toBeNull();
  });

  it("stays filled when the player names the address alone again", async () => {
    const { core, big } = await twoPlayers();
    const hash = core.blobs.put(lamps, "image/png", png(3));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    plays(core, lamps, "big", { artworkKey: cover });
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, big)).toBe(hash);
  });

  it("never fills over a player's own picture, and keeps the first picture for an address", async () => {
    const { core, mini, big } = await twoPlayers();
    const first = core.blobs.put(lamps, "image/png", png(4));
    const second = core.blobs.put(lamps, "image/png", png(5));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: first });
    plays(core, lamps, "big", { artworkKey: cover, artwork: second });
    expect(shown(core, mini)).toBe(first);
    expect(shown(core, big)).toBe(second);

    const third = player(core, lamps, "third");
    plays(core, lamps, "third", { artworkKey: cover });
    expect(shown(core, third)).toBe(first);
  });

  it("isn't taught by a picture its driver never put", async () => {
    const { core, big } = await twoPlayers();
    const elsewhere = core.blobs.put(other, "image/png", png(6));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: elsewhere });
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, big)).toBeUndefined();
  });

  it("fills a player of another driver, which then holds the picture too", async () => {
    const { core, big } = await twoPlayers();
    const speaker = player(core, other, "speaker");
    const hash = core.blobs.put(other, "image/png", png(7));
    plays(core, other, "speaker", { artworkKey: cover, artwork: hash });
    plays(core, lamps, "big", { artworkKey: cover });
    expect(shown(core, big)).toBe(hash);

    // The teacher moves on: the picture stays while the big one names it,
    // then goes a minute after it stops.
    plays(core, other, "speaker", null);
    core.advance(2 * blobKeptMs);
    core.blobs.sweep();
    expect(core.blobs.get(hash)).not.toBeNull();
    expect(shown(core, speaker)).toBeUndefined();

    plays(core, lamps, "big", null);
    core.advance(blobKeptMs - 1);
    core.blobs.sweep();
    expect(core.blobs.get(hash)).not.toBeNull();
    core.advance(1);
    core.blobs.sweep();
    expect(core.blobs.get(hash)).toBeNull();
  });

  it("takes the driver's own picture in place of one it borrowed", async () => {
    const { core, big } = await twoPlayers();
    player(core, other, "speaker");
    const theirs = core.blobs.put(other, "image/png", png(13));
    plays(core, other, "speaker", { artworkKey: cover, artwork: theirs });
    plays(core, lamps, "big", { artworkKey: cover });
    expect(shown(core, big)).toBe(theirs);

    const ours = core.blobs.put(lamps, "image/png", png(14));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: ours });
    const third = player(core, lamps, "third");
    plays(core, lamps, "third", { artworkKey: cover });

    expect(shown(core, third)).toBe(ours);
  });

  it("prefers the player's own driver's picture to another's", async () => {
    const { core, big } = await twoPlayers();
    player(core, other, "speaker");
    const theirs = core.blobs.put(other, "image/png", png(8));
    const ours = core.blobs.put(lamps, "image/png", png(9));
    plays(core, other, "speaker", { artworkKey: cover, artwork: theirs });
    plays(core, lamps, "mini", { artworkKey: cover, artwork: ours });
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, big)).toBe(ours);
  });

  it("fills Apple Home Devices players only from their own driver", async () => {
    const core = await testCore();
    const apple = "sanctum.apple-home-devices";
    const appleCover =
      "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/f3/da/6f/cover.png/{w}x{h}{c}.{f}";
    const waiting = player(core, apple, "waiting");
    const reporting = player(core, apple, "reporting");
    player(core, apple, "source");
    player(core, other, "speaker");
    plays(core, apple, "waiting", { artworkKey: appleCover });

    const otherPicture = core.blobs.put(other, "image/png", png(1));
    plays(core, other, "speaker", {
      artworkKey: appleCover,
      artwork: otherPicture,
    });
    plays(core, apple, "reporting", { artworkKey: appleCover });

    expect(shown(core, waiting)).toBeUndefined();
    expect(shown(core, reporting)).toBeUndefined();

    const applePicture = core.blobs.put(apple, "image/png", png(2));
    plays(core, apple, "source", {
      artworkKey: appleCover,
      artwork: applePicture,
    });
    expect(shown(core, waiting)).toBe(applePicture);
    expect(shown(core, reporting)).toBe(applePicture);
  });

  it("goes with the driver that handed the picture over", async () => {
    const { core, mini, big } = await twoPlayers();
    const hash = core.blobs.put(lamps, "image/png", png(10));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    core.blobs.removeApp(lamps);
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBeUndefined();
  });

  it("is taught again by a picture put again after the core restarts", async () => {
    const { core } = await twoPlayers();
    const bytes = png(11);
    const hash = core.blobs.put(lamps, "image/png", bytes);
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    await core.stop();

    // The stored state already names the picture, so the same report
    // changes nothing; it still teaches the address.
    const restarted = await testCore({ dataDir: core.dataDir });
    restarted.blobs.put(lamps, "image/png", bytes);
    plays(restarted, lamps, "mini", { artworkKey: cover, artwork: hash });
    const big = restarted.devices.idFor(lamps, "big")!;
    plays(restarted, lamps, "big", { artworkKey: cover });

    expect(shown(restarted, big)).toBe(hash);
  });

  it("fills a player whose report names a picture the core no longer has", async () => {
    const { core, big } = await twoPlayers();
    const hash = core.blobs.put(lamps, "image/png", png(17));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: hash });
    plays(core, lamps, "big", {
      artworkKey: cover,
      artwork: "0".repeat(64),
    });

    expect(shown(core, big)).toBe(hash);
  });

  it("fills a player again after a restart when the picture comes back as other bytes", async () => {
    const { core, big } = await twoPlayers();
    const before = core.blobs.put(lamps, "image/png", png(15));
    plays(core, lamps, "mini", { artworkKey: cover, artwork: before });
    plays(core, lamps, "big", { artworkKey: cover });
    expect(shown(core, big)).toBe(before);
    await core.stop();

    // The big one's stored state names a picture the core no longer has.
    const restarted = await testCore({ dataDir: core.dataDir });
    const after = restarted.blobs.put(lamps, "image/png", png(16));
    plays(restarted, lamps, "mini", { artworkKey: cover, artwork: after });

    expect(shown(restarted, big)).toBe(after);
  });

  it("leaves a player without a picture where none has been handed over", async () => {
    const { core, big } = await twoPlayers();
    const hash = core.blobs.put(lamps, "image/png", png(12));
    plays(core, lamps, "mini", { artworkKey: otherCover, artwork: hash });
    plays(core, lamps, "big", { artworkKey: cover });

    expect(shown(core, big)).toBeUndefined();
  });

  it("is refused where it isn't an https URL", async () => {
    const { core } = await twoPlayers();
    expect(() => plays(core, lamps, "big", { artworkKey: "original" })).toThrow(
      /cannot take/,
    );
  });
});

describe("the catalog", () => {
  const app = "sanctum.example";
  const otherApp = "sanctum.other";

  // A player of the app's whose state names a key and no picture.
  function waiting(blobs: ReturnType<typeof createBlobs>, key: string) {
    blobs.deviceChanged({
      id: `waiting-${key}`,
      before: null,
      after: {
        id: `waiting-${key}`,
        driver: app,
        capabilities: [
          { kind: "media", observed: { media: { artworkKey: key } } },
        ],
      } as unknown as DeviceInfo,
    });
  }

  it("lists the players that name an address", () => {
    const blobs = createBlobs({ log: () => {} });
    waiting(blobs, cover);
    expect(blobs.keyed(cover)).toEqual([`waiting-${cover}`]);
    expect(blobs.keyed(otherCover)).toEqual([]);
  });

  it("fills from a picture that fits where another doesn't", () => {
    const blobs = createBlobs({ log: () => {} });
    const big = (content: number) => {
      const bytes = new Uint8Array(maxBlobBytes);
      bytes.set(png(content));
      return bytes;
    };
    const fit = Math.floor(maxAppBlobBytes / maxBlobBytes);
    // The app's own pictures, each named, leave room for a small one only.
    for (let each = 0; each < fit; each += 1) {
      const hash = blobs.put(app, "image/png", big(each));
      blobs.deviceChanged({
        id: `own-${each}`,
        before: null,
        after: {
          id: `own-${each}`,
          driver: app,
          capabilities: [
            { kind: "media", observed: { media: { artwork: hash } } },
          ],
        } as unknown as DeviceInfo,
      });
    }
    const third = "sanctum.third";
    const large = blobs.put(otherApp, "image/png", big(200));
    const small = blobs.put(third, "image/png", png(201));
    blobs.learn(otherApp, cover, large);
    blobs.learn(third, cover, small);

    expect(blobs.fill(app, cover)).toBe(small);
  });

  it("never lets an app's own picture go to make room for a fill", () => {
    const blobs = createBlobs({ log: () => {} });
    const big = (content: number) => {
      const bytes = new Uint8Array(maxBlobBytes);
      bytes.set(png(content));
      return bytes;
    };
    const fit = Math.floor(maxAppBlobBytes / maxBlobBytes);
    // Put moments ago and not yet named, as for the report on its way.
    const own = Array.from({ length: fit }, (_, each) =>
      blobs.put(app, "image/png", big(each)),
    );
    const theirs = blobs.put(otherApp, "image/png", big(200));
    blobs.learn(otherApp, cover, theirs);

    expect(blobs.fill(app, cover)).toBeNull();
    for (const hash of own) expect(blobs.get(hash)).not.toBeNull();
  });

  it("fills nothing for an app at its caps", () => {
    const blobs = createBlobs({ log: () => {} });
    const big = (content: number) => {
      const bytes = new Uint8Array(maxBlobBytes);
      bytes.set(png(content));
      return bytes;
    };
    const fit = Math.floor(maxAppBlobBytes / maxBlobBytes);
    // The app's own pictures, each named, fill its caps.
    for (let each = 0; each < fit; each += 1) {
      const hash = blobs.put(app, "image/png", big(each));
      blobs.deviceChanged({
        id: `own-${each}`,
        before: null,
        after: {
          id: `own-${each}`,
          driver: app,
          capabilities: [
            { kind: "media", observed: { media: { artwork: hash } } },
          ],
        } as unknown as DeviceInfo,
      });
    }
    const theirs = blobs.put(otherApp, "image/png", big(200));
    expect(blobs.learn(otherApp, cover, theirs)).toBe(true);

    expect(blobs.fill(app, cover)).toBeNull();
    expect(blobs.fill(otherApp, cover)).toBe(theirs);
  });

  it("keeps a few addresses for each picture", () => {
    const blobs = createBlobs({ log: () => {} });
    const hash = blobs.put(app, "image/png", png(1));
    const taught = Array.from({ length: 6 }, (_, each) =>
      blobs.learn(app, `https://images.example.com/${each}.jpg`, hash),
    );
    expect(taught).toEqual([true, true, true, true, false, false]);
  });

  it("forgets an address with its picture", () => {
    const blobs = createBlobs({ log: () => {} });
    const hash = blobs.put(app, "image/png", png(1));
    blobs.learn(app, cover, hash);
    blobs.removeApp(app);
    expect(blobs.fill(otherApp, cover)).toBeNull();
    expect(blobs.learn(otherApp, cover, hash)).toBe(false);
  });
});
