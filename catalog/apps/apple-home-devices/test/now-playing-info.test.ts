import { NowPlayingInfo, PlaybackState } from "node-appletv-remote";
import { MessageType } from "node-appletv-remote/dist/mrp/messages.js";
import { PlayerState } from "node-appletv-remote/dist/mrp/player-state.js";
import { describe, expect, it } from "vitest";

import { playingOf } from "../src/boxes.js";
import { mediaOf } from "../src/playing.js";
import { episodeTitle, tvAppEpisode } from "./packed-info.js";

// What the TV app tells of an episode, through node-appletv-remote's player
// state as patched, as Sanctum shows it: MRP's season, episode and series
// stay empty, and the season and episode come from the item's packed info.

const tvApp = {
  bundleIdentifier: "com.apple.TVWatchList",
  displayName: "TV",
};

/** A SetState as the TV app sends it, with one item in its queue. */
function setState(metadata: Record<string, unknown>) {
  return {
    playerPath: {
      client: tvApp,
      player: { identifier: "MediaRemote-DefaultPlayer" },
    },
    playbackState: PlaybackState.Playing,
    playbackQueue: {
      location: 0,
      contentItems: [{ identifier: "item-1", metadata }],
    },
  };
}

const episode = {
  title: "12 12 12",
  contentIdentifier: "sanctum.example.episode.1",
  mediaType: 2,
  duration: 2_700,
};

describe("an episode in the TV app", () => {
  it("keeps a copy of the item's packed info, not the frame it came in", () => {
    const frame = new Uint8Array(tvAppEpisode.length + 64);
    frame.set(tvAppEpisode, 32);
    const packed = Buffer.from(frame.buffer, 32, tvAppEpisode.length);
    const state = new PlayerState();
    state.update(
      MessageType.SetState,
      setState({ ...episode, nowPlayingInfoData: packed }),
    );
    const kept = state.snapshot().nowPlayingInfoData;
    expect(kept).toBeInstanceOf(Uint8Array);
    expect(kept?.buffer).not.toBe(frame.buffer);
    expect(Buffer.from(kept!).equals(tvAppEpisode)).toBe(true);
  });

  it("keeps none past 64 KiB", () => {
    const state = new PlayerState();
    state.update(
      MessageType.SetState,
      setState({ ...episode, nowPlayingInfoData: new Uint8Array(65 * 1_024) }),
    );
    expect(state.snapshot().nowPlayingInfoData).toBeUndefined();
  });

  it("shows as an episode with its season and number, under the TV's own title", () => {
    const state = new PlayerState();
    state.update(
      MessageType.SetState,
      setState({ ...episode, nowPlayingInfoData: tvAppEpisode }),
    );
    const playing = playingOf(state.snapshot());
    expect(playing).toMatchObject({
      state: "playing",
      title: "12 12 12",
      series: "",
      season: 1,
      episode: 1,
      kind: "video",
    });
    expect(mediaOf(playing, Date.now())).toEqual({
      title: "12 12 12",
      season: 1,
      episode: 1,
      type: "episode",
      duration: 2_700,
    });
  });

  it("takes the packed episode title where the item has none", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { mediaType: 2, nowPlayingInfoData: tvAppEpisode },
    );
    expect(playingOf(info).title).toBe(episodeTitle);
  });

  it("prefers MRP's own season and episode where the box sends them", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      {
        ...episode,
        seriesName: "Example Show",
        seasonNumber: 4,
        episodeNumber: 7,
        nowPlayingInfoData: tvAppEpisode,
      },
    );
    expect(playingOf(info)).toMatchObject({
      series: "Example Show",
      season: 4,
      episode: 7,
    });
  });

  it("stays a video when the packed info says no season or episode", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { ...episode, nowPlayingInfoData: Buffer.from("not a property list") },
    );
    expect(mediaOf(playingOf(info), Date.now())?.type).toBe("video");
  });
});
