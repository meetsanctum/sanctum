import { NowPlayingInfo, PlaybackState } from "node-appletv-remote";
import { MessageType } from "node-appletv-remote/dist/mrp/messages.js";
import { PlayerState } from "node-appletv-remote/dist/mrp/player-state.js";
import { describe, expect, it } from "vitest";

import { playingOf } from "../src/boxes.js";
import { mediaOf } from "../src/playing.js";
import { episodeTitle, numbersInAList, tvAppEpisode } from "./packed-info.js";

// What the TV app tells of an episode, through node-appletv-remote's player
// state as patched, as Sanctum shows it: MRP's season, episode and series
// stay empty, and the season and episode come from the item's packed info.

const tvApp = {
  bundleIdentifier: "com.apple.TVWatchList",
  displayName: "TV",
};

/** A SetState as the TV app sends it, with one item in its queue. */
function setState(
  metadata: Record<string, unknown>,
  playerIdentifier = "MediaRemote-DefaultPlayer",
) {
  return {
    playerPath: {
      client: tvApp,
      player: { identifier: playerIdentifier },
    },
    playbackState: PlaybackState.Playing,
    playbackQueue: {
      location: 0,
      contentItems: [{ identifier: "item-1", metadata }],
    },
  };
}

function updateItem(state: PlayerState, metadata: Record<string, unknown>) {
  state.update(MessageType.UpdateContentItem, {
    playerPath: setState({}).playerPath,
    contentItems: [{ identifier: "item-1", metadata }],
  });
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

  it("prioritizes the selected player when the packed info cache is full", () => {
    const state = new PlayerState();
    for (let i = 0; i < 8; i += 1) {
      state.update(
        MessageType.SetState,
        setState(
          { ...episode, nowPlayingInfoData: tvAppEpisode },
          `player-${i}`,
        ),
      );
    }
    const next = setState(
      { ...episode, nowPlayingInfoData: numbersInAList },
      "player-8",
    );
    state.update(MessageType.SetState, next);
    state.update(MessageType.SetNowPlayingPlayer, next);
    expect(state.snapshot().nowPlayingInfoData).toBeUndefined();

    state.update(MessageType.SetState, next);
    expect(playingOf(state.snapshot())).toMatchObject({
      season: 3,
      episode: 12,
    });

    state.update(MessageType.SetNowPlayingPlayer, setState({}, "player-0"));
    expect(state.snapshot().nowPlayingInfoData).toBeUndefined();
  });

  it.each([
    { change: "queue is replaced", type: MessageType.SetState },
    { change: "player is removed", type: MessageType.RemovePlayer },
    { change: "client is removed", type: MessageType.RemoveClient },
  ])("releases packed info when the $change", ({ type }) => {
    const state = new PlayerState();
    const packed = { ...episode, nowPlayingInfoData: tvAppEpisode };
    for (let i = 0; i < 8; i += 1) {
      state.update(MessageType.SetState, setState(packed, `player-${i}`));
    }
    state.update(type, setState(episode, "player-0"));
    const next = setState(packed, "other-player");
    state.update(MessageType.SetState, next);
    state.update(MessageType.SetNowPlayingClient, next);
    state.update(MessageType.SetNowPlayingPlayer, next);
    expect(playingOf(state.snapshot())).toMatchObject({
      season: 1,
      episode: 1,
    });
  });

  it("shows as an episode with its season and number, under the TV's own title", () => {
    const state = new PlayerState();
    state.update(
      MessageType.SetState,
      setState({ ...episode, nowPlayingInfoData: numbersInAList }),
    );
    const playing = playingOf(state.snapshot());
    expect(playing).toMatchObject({
      state: "playing",
      title: "12 12 12",
      series: "",
      season: 3,
      episode: 12,
      kind: "video",
    });
    expect(mediaOf(playing, Date.now())).toEqual({
      title: "12 12 12",
      season: 3,
      episode: 12,
      type: "episode",
      duration: 2_700,
    });
  });

  it("shows episode details that arrive after playback starts", () => {
    const state = new PlayerState();
    state.update(MessageType.SetState, setState(episode));
    expect(mediaOf(playingOf(state.snapshot()), Date.now())?.type).toBe(
      "video",
    );

    updateItem(state, { nowPlayingInfoData: numbersInAList });
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toMatchObject({
      type: "episode",
      season: 3,
      episode: 12,
    });
  });

  it("keeps omitted packed info and clears it when a replacement is too large", () => {
    const state = new PlayerState();
    state.update(
      MessageType.SetState,
      setState({ ...episode, nowPlayingInfoData: tvAppEpisode }),
    );
    const kept = state.snapshot().nowPlayingInfoData;
    expect(kept).toBeDefined();

    updateItem(state, { title: "Updated title" });
    expect(state.snapshot().nowPlayingInfoData).toBe(kept);

    updateItem(state, { nowPlayingInfoData: new Uint8Array(65 * 1_024) });
    expect(state.snapshot().nowPlayingInfoData).toBeUndefined();
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toMatchObject({
      title: "Updated title",
      type: "video",
    });
  });

  it("takes the packed episode title where the item has none", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { mediaType: 2, nowPlayingInfoData: tvAppEpisode },
    );
    expect(playingOf(info).title).toBe(episodeTitle);
  });

  it("takes the packed episode title when the item's title is whitespace", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { ...episode, title: " \t ", nowPlayingInfoData: tvAppEpisode },
    );
    expect(mediaOf(playingOf(info), Date.now())?.title).toBe(episodeTitle);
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

  it.each([-1, 1.5, 100_001])(
    "takes the packed numbers when MRP's numbers are out of range (%s)",
    (value) => {
      const info = new NowPlayingInfo(
        { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
        {
          ...episode,
          seasonNumber: value,
          episodeNumber: value,
          nowPlayingInfoData: numbersInAList,
        },
      );
      expect(mediaOf(playingOf(info), Date.now())).toMatchObject({
        type: "episode",
        season: 3,
        episode: 12,
      });
    },
  );

  it.each([
    { metadata: { seasonNumber: 3 }, type: "video" },
    { metadata: { episodeNumber: 12 }, type: "video" },
    { metadata: { seriesName: "Example Show" }, type: "episode" },
  ])("classifies a video with $metadata as $type", ({ metadata, type }) => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { ...episode, ...metadata },
    );
    expect(mediaOf(playingOf(info), Date.now())?.type).toBe(type);
  });

  it("stays a video when the packed info says no season or episode", () => {
    const info = new NowPlayingInfo(
      { playbackState: PlaybackState.Playing, playerPath: { client: tvApp } },
      { ...episode, nowPlayingInfoData: Buffer.from("not a property list") },
    );
    expect(mediaOf(playingOf(info), Date.now())?.type).toBe("video");
  });
});

describe("a live radio station on a HomePod", () => {
  // As a HomePod mini says it: the station's item has no length, and its
  // elapsed time counts the stream from when it started, across its songs.
  const station = {
    title: "If I Didn't Know You",
    trackArtistName: "The Red Clay Strays",
    albumName: "If I Didn't Know You - Single",
    mediaType: 1,
    isAlwaysLive: true,
    playbackRate: 1,
    elapsedTime: 127.121072334,
    elapsedTimeTimestamp: 818_016_772.074,
    artworkAvailable: true,
  };
  const playerPath = {
    client: { bundleIdentifier: "com.apple.Music", displayName: "Music" },
    player: { identifier: "MediaRemote-DefaultPlayer" },
  };

  function homePodQueue(
    metadata: Record<string, unknown>,
    identifier = "station::STREAM",
  ) {
    return {
      playerPath,
      playbackState: PlaybackState.Playing,
      playbackQueue: {
        location: 0,
        contentItems: [{ identifier, metadata }],
      },
    };
  }

  function homePodState(metadata: Record<string, unknown>) {
    const state = new PlayerState();
    state.update(MessageType.SetState, homePodQueue(metadata));
    return state;
  }

  it("shows what plays with no place or length of its own", () => {
    const playing = playingOf(homePodState(station).snapshot());
    expect(playing).toMatchObject({ live: true, position: 127.121072334 });
    const media = mediaOf(playing, Date.now());
    expect(media).toMatchObject({
      title: "If I Didn't Know You",
      artist: "The Red Clay Strays",
      album: "If I Didn't Know You - Single",
      live: true,
    });
    expect(media).not.toHaveProperty("position");
    expect(media).not.toHaveProperty("positionAt");
    expect(media).not.toHaveProperty("duration");
  });

  it("omits the duration even when a live item reports one", () => {
    const snapshot = homePodState({ ...station, duration: 190 }).snapshot();
    expect(snapshot.duration).toBe(190);
    const media = mediaOf(playingOf(snapshot), Date.now());
    expect(media).toMatchObject({ title: station.title });
    expect(media).not.toHaveProperty("duration");
  });

  it("omits timing when the live flag arrives without a queue", () => {
    const state = new PlayerState();
    state.update(MessageType.SetState, {
      playerPath,
      playbackState: PlaybackState.Playing,
      nowPlayingInfo: {
        title: station.title,
        isAlwaysLive: true,
        elapsedTime: station.elapsedTime,
        timestamp: station.elapsedTimeTimestamp,
        duration: 190,
      },
    });
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toEqual({
      title: station.title,
      live: true,
    });
  });

  it("keeps the live flag when an artwork reply refreshes the same queue item", () => {
    const state = homePodState(station);
    const refreshed = { title: station.title, elapsedTime: 128 };
    state.update(MessageType.SetState, homePodQueue(refreshed));
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toEqual({
      title: station.title,
      live: true,
    });

    state.update(MessageType.SetState, {
      playerPath,
      nowPlayingInfo: { isAlwaysLive: false },
    });
    state.update(MessageType.SetState, homePodQueue(refreshed));
    expect(state.snapshot().isAlwaysLive).toBe(false);

    state.update(
      MessageType.SetState,
      homePodQueue({ ...refreshed, isAlwaysLive: true }),
    );
    expect(state.snapshot().isAlwaysLive).toBe(true);

    const song = { title: "Album song", duration: 190, elapsedTime: 5 };
    state.update(MessageType.SetState, homePodQueue(song, "song"));
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toEqual({
      title: song.title,
      position: 5,
      duration: 190,
    });
  });

  it("shows song timing when direct playback leaves an unidentified station", () => {
    const state = new PlayerState();
    state.update(MessageType.SetState, {
      playerPath,
      playbackState: PlaybackState.Playing,
      nowPlayingInfo: { title: station.title, isAlwaysLive: true },
    });
    const song = { title: "Album song", duration: 190, elapsedTime: 5 };
    state.update(MessageType.SetState, {
      playerPath,
      nowPlayingInfo: { ...song, uniqueIdentifier: 123 },
    });
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toEqual({
      title: song.title,
      duration: 190,
      position: 5,
    });
  });

  it("uses the latest explicit live flag from direct or queue updates", () => {
    const state = homePodState(station);
    state.update(MessageType.SetState, {
      playerPath,
      nowPlayingInfo: { isAlwaysLive: false, elapsedTime: 5, duration: 190 },
    });
    expect(mediaOf(playingOf(state.snapshot()), Date.now())).toMatchObject({
      position: 5,
      duration: 190,
    });

    state.update(MessageType.UpdateContentItem, {
      playerPath,
      contentItems: [
        { identifier: "station::STREAM", metadata: { elapsedTime: 10 } },
      ],
    });
    expect(state.snapshot().isAlwaysLive).toBe(false);

    state.update(MessageType.UpdateContentItem, {
      playerPath,
      contentItems: [
        { identifier: "station::STREAM", metadata: { isAlwaysLive: true } },
      ],
    });
    expect(state.snapshot().isAlwaysLive).toBe(true);

    state.update(MessageType.UpdateContentItem, {
      playerPath,
      contentItems: [
        { identifier: "station::STREAM", metadata: { isAlwaysLive: false } },
      ],
    });
    const media = mediaOf(playingOf(state.snapshot()), Date.now());
    expect(media).not.toHaveProperty("live");
    expect(media?.position).toBe(10);
  });

  it("keeps the place of an item that isn't live", () => {
    const playing = playingOf(
      homePodState({
        ...station,
        isAlwaysLive: false,
        duration: 190,
      }).snapshot(),
    );
    expect(playing.live).toBe(false);
    expect(mediaOf(playing, Date.now())).toMatchObject({
      position: 127.121072334,
      duration: 190,
    });
  });
});
