import { describe, expect, it } from "vitest";

import type { Playing } from "@meetsanctum/apple-home-connect";
import { mediaOf } from "../src/playing.js";

// A live radio station, as a HomePod mini says it: the station's item has no
// length, and its elapsed time counts the stream across its songs.
const station: Playing = {
  state: "playing",
  app: { id: "com.apple.Music", name: "Music" },
  title: "A Song",
  artist: "A Band",
  album: "A Single",
  series: "",
  kind: "music",
  live: true,
  position: 127.1,
  positionAt: Date.UTC(2026, 11, 3),
};

describe("a live item", () => {
  it("shows what plays with no place or length of its own", () => {
    const media = mediaOf(station, Date.now());
    expect(media).toMatchObject({
      title: "A Song",
      artist: "A Band",
      album: "A Single",
      live: true,
    });
    expect(media).not.toHaveProperty("position");
    expect(media).not.toHaveProperty("positionAt");
    expect(media).not.toHaveProperty("duration");
  });

  it("leaves out a length even where the item gives one", () => {
    expect(
      mediaOf({ ...station, duration: 190 }, Date.now()),
    ).not.toHaveProperty("duration");
  });

  it("keeps the place of an item that isn't live", () => {
    const media = mediaOf(
      { ...station, live: false, duration: 190 },
      station.positionAt!,
    );
    expect(media).not.toHaveProperty("live");
    expect(media).toMatchObject({ position: 127.1, duration: 190 });
  });
});
