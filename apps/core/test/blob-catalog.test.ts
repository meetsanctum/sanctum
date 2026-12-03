import {
  blobKeptMs,
  maxAppBlobBytes,
  maxBlobBytes,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import { eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";

import { createBlobs } from "../src/blobs/blobs.js";
import { deviceCapabilities } from "../src/devices/schema.js";
import { lampsCore, openLive, settled } from "./devices-support.js";
import { claimed, post, testCore } from "./support.js";

// Players from one driver can share a picture by its address.

const cover = "https://images.example.com/cover/{w}x{h}.jpg";
const otherCover = "https://images.example.com/other/{w}x{h}.jpg";
const example = "sanctum.example";
const other = "sanctum.example.second";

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
  const core = await testCore();
  return {
    core,
    mini: player(core, example, "mini"),
    big: player(core, example, "big"),
  };
}

describe("a picture's address", () => {
  it("fills a player that names it with the picture another player handed over", async () => {
    const { core, mini, big } = await twoPlayers();
    const hash = core.blobs.put(example, "image/png", png(1));
    plays(core, example, "mini", { artworkKey: cover, artwork: hash });
    plays(core, example, "big", { artworkKey: cover });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBe(hash);
  });

  it("fills a player waiting for it once another player brings the picture", async () => {
    const { core, mini, big } = await twoPlayers();
    const maya = await claimed(core);
    plays(core, example, "big", { artworkKey: cover });
    expect(shown(core, big)).toBeUndefined();
    const seenBefore = core.devices.get(big)?.lastSeenAt;
    const live = await openLive(core, maya.token);
    onTestFinished(() => live.socket.close());

    core.advance(5_000);
    const hash = core.blobs.put(example, "image/png", png(2));
    plays(core, example, "mini", { artworkKey: cover, artwork: hash });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBe(hash);
    // Filling it isn't the big one answering.
    expect(core.devices.get(big)?.lastSeenAt).toBe(seenBefore);
    await settled();
    expect(live.messages).toContainEqual({
      type: "device",
      id: big,
      device: expect.objectContaining({
        capabilities: [
          expect.objectContaining({
            id: "playback",
            state: expect.objectContaining({
              media: { title: "Sunrise", artwork: hash },
            }),
          }),
        ],
      }),
    });
  });

  it("keeps the filled picture when another waiting player goes idle", async () => {
    const { core, big } = await twoPlayers();
    player(core, example, "third");
    plays(core, example, "big", { artworkKey: cover });
    plays(core, example, "third", { artworkKey: cover });
    plays(core, example, "third", null);

    const hash = core.blobs.put(example, "image/png", png(2));
    plays(core, example, "mini", { artworkKey: cover, artwork: hash });
    plays(core, example, "mini", null);
    core.advance(blobKeptMs);
    core.blobs.sweep();

    expect(shown(core, big)).toBe(hash);
    expect(core.blobs.get(hash)).not.toBeNull();
  });

  it("stops a removed driver with two players waiting for pictures", async () => {
    const { core, maya } = await lampsCore({ origin: "official" });
    const driver = "test.lamps";
    const mini = player(core, driver, "mini");
    const big = player(core, driver, "big");
    plays(core, driver, "mini", { artworkKey: cover });
    plays(core, driver, "big", { artworkKey: otherCover });
    expect(core.apps.isRunning(driver)).toBe(true);

    const removed = await post(core, `/api/apps/${driver}/remove`, {}, maya);

    expect(removed.statusCode).toBe(200);
    expect(core.apps.isRunning(driver)).toBe(false);
    expect(core.devices.get(mini)).toBeNull();
    expect(core.devices.get(big)).toBeNull();
  });

  it("stays filled when the player names the address alone again", async () => {
    const { core, big } = await twoPlayers();
    const hash = core.blobs.put(example, "image/png", png(3));
    plays(core, example, "mini", { artworkKey: cover, artwork: hash });
    plays(core, example, "big", { artworkKey: cover });
    plays(core, example, "big", { artworkKey: cover });

    expect(shown(core, big)).toBe(hash);
  });

  it("never fills over a player's own picture, and keeps the first picture for an address", async () => {
    const { core, mini, big } = await twoPlayers();
    const first = core.blobs.put(example, "image/png", png(4));
    const second = core.blobs.put(example, "image/png", png(5));
    plays(core, example, "mini", { artworkKey: cover, artwork: first });
    plays(core, example, "big", { artworkKey: cover, artwork: second });
    expect(shown(core, mini)).toBe(first);
    expect(shown(core, big)).toBe(second);

    const third = player(core, example, "third");
    plays(core, example, "third", { artworkKey: cover });
    expect(shown(core, third)).toBe(first);
  });

  it("isn't taught by a picture its driver never put", async () => {
    const { core, big } = await twoPlayers();
    const elsewhere = core.blobs.put(other, "image/png", png(6));
    plays(core, example, "mini", { artworkKey: cover, artwork: elsewhere });
    plays(core, example, "big", { artworkKey: cover });

    expect(shown(core, big)).toBeUndefined();
  });

  it("fills players only from the driver that reported the picture", async () => {
    const { core, big } = await twoPlayers();
    const speaker = player(core, other, "speaker");
    const later = player(core, example, "later");
    plays(core, example, "big", { artworkKey: cover });
    const theirs = core.blobs.put(other, "image/png", png(8));
    plays(core, other, "speaker", { artworkKey: cover, artwork: theirs });
    expect(shown(core, big)).toBeUndefined();
    plays(core, example, "later", { artworkKey: cover });
    expect(shown(core, later)).toBeUndefined();
    core.blobs.removeApp(other);
    expect(core.blobs.get(theirs)).toBeNull();

    const ours = core.blobs.put(example, "image/png", png(9));
    plays(core, example, "mini", { artworkKey: cover, artwork: ours });
    expect(shown(core, speaker)).toBe(theirs);
    expect(shown(core, big)).toBe(ours);
    expect(shown(core, later)).toBe(ours);
  });

  it("goes with the driver that handed the picture over", async () => {
    const { core, mini, big } = await twoPlayers();
    const hash = core.blobs.put(example, "image/png", png(10));
    plays(core, example, "mini", { artworkKey: cover, artwork: hash });
    core.blobs.removeApp(example);
    plays(core, example, "big", { artworkKey: cover });

    expect(shown(core, mini)).toBe(hash);
    expect(shown(core, big)).toBeUndefined();
  });

  it("is taught again by a picture put again after the core restarts", async () => {
    const { core, big } = await twoPlayers();
    const bytes = png(11);
    const hash = core.blobs.put(example, "image/png", bytes);
    plays(core, example, "mini", { artwork: hash });
    plays(core, example, "big", { artworkKey: cover });
    expect(shown(core, big)).toBeUndefined();
    await core.stop();

    // The stored state already names the picture, so the same report
    // changes nothing; it still teaches the address.
    const restarted = await testCore({ dataDir: core.dataDir });
    restarted.blobs.put(example, "image/png", bytes);
    plays(restarted, example, "mini", { artworkKey: cover, artwork: hash });
    expect(shown(restarted, big)).toBe(hash);
  });

  it("refills both catalog pictures after a restart when the hash changes", async () => {
    const { core, mini, big } = await twoPlayers();
    const later = player(core, example, "later");
    plays(core, example, "big", { artworkKey: cover });
    const first = core.blobs.put(example, "image/png", png(11));
    plays(core, example, "mini", { artworkKey: cover, artwork: first });
    plays(core, example, "later", { artworkKey: cover });
    expect(shown(core, big)).toBe(first);
    expect(shown(core, later)).toBe(first);
    await core.stop();

    const restarted = await testCore({ dataDir: core.dataDir });
    expect(shown(restarted, big)).toBeUndefined();
    expect(shown(restarted, later)).toBeUndefined();
    expect(shown(restarted, mini)).toBe(first);

    const fresh = restarted.blobs.put(example, "image/png", png(12));
    plays(restarted, example, "mini", { artworkKey: cover, artwork: fresh });
    expect(shown(restarted, big)).toBe(fresh);
    expect(shown(restarted, later)).toBe(fresh);
  });

  it("matches a signed address without saving or returning it", async () => {
    const { core, big, mini } = await twoPlayers();
    const address =
      "https://cover:password@images.example.com/cover?signature=secret";
    plays(core, example, "big", { artworkKey: address });
    const hash = core.blobs.put(example, "image/png", png(12));
    plays(core, example, "mini", { artworkKey: address, artwork: hash });

    for (const id of [big, mini]) {
      const saved = core.db
        .select()
        .from(deviceCapabilities)
        .where(eq(deviceCapabilities.deviceId, id))
        .get();
      expect(saved?.observed).toEqual({
        activity: "playing",
        media: { title: "Sunrise", artwork: hash },
      });
      expect(saved?.artworkCatalogKey).toEqual(
        id === big ? expect.stringMatching(/^[0-9a-f]{64}$/) : null,
      );
      expect(core.devices.get(id)?.capabilities[0]?.observed).toEqual(
        saved?.observed,
      );
    }
  });

  it("replaces a saved address and stale hash with a waiting key at startup", async () => {
    const { core, big } = await twoPlayers();
    const stale = core.blobs.put(example, "image/png", png(12));
    core.db
      .update(deviceCapabilities)
      .set({
        observed: {
          activity: "playing",
          media: { title: "Sunrise", artworkKey: cover, artwork: stale },
        },
      })
      .where(eq(deviceCapabilities.deviceId, big))
      .run();
    await core.stop();

    const restarted = await testCore({ dataDir: core.dataDir });
    expect(restarted.devices.get(big)?.capabilities[0]?.observed).toEqual({
      activity: "playing",
      media: { title: "Sunrise" },
    });
    const fresh = restarted.blobs.put(example, "image/png", png(13));
    plays(restarted, example, "mini", { artworkKey: cover, artwork: fresh });
    expect(shown(restarted, big)).toBe(fresh);
  });

  it("leaves a player without a picture where none has been handed over", async () => {
    const { core, big } = await twoPlayers();
    const hash = core.blobs.put(example, "image/png", png(12));
    plays(core, example, "mini", { artworkKey: otherCover, artwork: hash });
    plays(core, example, "big", { artworkKey: cover });

    expect(shown(core, big)).toBeUndefined();
  });

  it("is refused where it isn't an https URL", async () => {
    const { core } = await twoPlayers();
    expect(() =>
      plays(core, example, "big", { artworkKey: "original" }),
    ).toThrow(/cannot take/);
  });
});

describe("the catalog", () => {
  const app = "sanctum.example";

  it("fills a picture the driver already holds at its caps", () => {
    const blobs = createBlobs({ log: () => {} });
    const big = (content: number) => {
      const bytes = new Uint8Array(maxBlobBytes);
      bytes.set(png(content));
      return bytes;
    };
    const fit = Math.floor(maxAppBlobBytes / maxBlobBytes);
    // The app's own pictures, each named, fill its caps.
    const first = blobs.put(app, "image/png", big(0));
    expect(blobs.learn(app, cover, first)).toBe(true);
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
    expect(blobs.fill(app, cover)).toBe(first);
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
    expect(blobs.fill(app, cover)).toBeNull();
    expect(blobs.learn(app, cover, hash)).toBe(false);
  });
});
