import { EventEmitter } from "node:events";

import { maxBlobBytes } from "@meetsanctum/app-sdk";
import * as appleHome from "@meetsanctum/apple-home-connect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createBoxes,
  NotAllowed,
  PlayerSleeping,
  Unreachable,
  type PlayerEndpoint,
} from "../src/boxes.js";

// HomePods go through apple-home-connect, which pairs each player afresh
// without a code: what the app asks of it and makes of what it gives.

vi.mock("@meetsanctum/apple-home-connect", async (original) => ({
  ...(await original<typeof appleHome>()),
  connectHomePod: vi.fn(),
  connectPlayer: vi.fn(),
}));

afterEach(() => {
  vi.resetAllMocks();
});

const homePod: PlayerEndpoint = {
  deviceId: "56:65:4C:D2:B4:B9",
  name: "Office",
  model: "AudioAccessory5,1",
  address: "192.0.2.10",
  airplayPort: 7000,
};

const station: appleHome.Playing = {
  state: "paused",
  rate: 0,
  app: { id: "com.apple.Music", name: "Music" },
  title: "A Song",
  artist: "A Band",
  album: "",
  series: "",
  kind: "music",
  position: 171,
  positionAt: 1_796_340_387_319,
  live: true,
  artwork: true,
};

function player(volume: number | null = 18.7) {
  return Object.assign(new EventEmitter(), {
    power: "on" as const,
    playing: station,
    volume,
    can: vi.fn(() => "yes" as const),
    send: vi.fn(async () => {}),
    setVolume: vi.fn(async () => {}),
    picture: vi.fn(async (): Promise<appleHome.Picture | null> => null),
    close: vi.fn(),
  });
}

async function open(opened = player()) {
  vi.mocked(appleHome.connectHomePod).mockResolvedValue(
    opened as unknown as appleHome.Player,
  );
  return createBoxes().play(homePod, null);
}

describe("a HomePod's player", () => {
  it("opens without keys at the AirPlay address, naming Sanctum", async () => {
    const connected = await open();
    expect(appleHome.connectHomePod).toHaveBeenCalledWith(
      { address: "192.0.2.10", port: 7000 },
      { name: "Sanctum" },
    );
    expect(appleHome.connectPlayer).not.toHaveBeenCalled();
    const { rate: _rate, ...shown } = station;
    expect(connected.playing).toEqual(shown);
    expect(connected.power).toBe("on");
  });

  it("says its volume level and sets a new one", async () => {
    const opened = player(18.7);
    const connected = await open(opened);
    expect(connected.volume).toBe(18.7);
    await connected.setVolume(30);
    expect(opened.setVolume).toHaveBeenCalledWith(30);

    const changed = vi.fn(() => connected.volume);
    connected.on("change", changed);
    opened.volume = 30;
    opened.emit("change");
    expect(changed).toHaveReturnedWith(30);
  });

  it("has no level before the HomePod says one", async () => {
    const connected = await open(player(null));
    expect(connected.volume).toBeNull();
  });

  it("passes playback on, and a refusal as it is", async () => {
    const opened = player();
    const connected = await open(opened);
    await connected.send("pause");
    expect(opened.send).toHaveBeenCalledWith("pause");
    const refused = new appleHome.Refused("not now");
    opened.setVolume.mockRejectedValue(refused);
    await expect(connected.setVolume(40)).rejects.toBe(refused);
  });

  it("asks for a picture 600 px wide and drops one over the blob limit", async () => {
    const opened = player();
    opened.picture.mockResolvedValue({
      type: "image/jpeg",
      data: new Uint8Array(maxBlobBytes + 1),
    });
    const connected = await open(opened);
    expect(await connected.picture()).toBeNull();
    expect(opened.picture).toHaveBeenCalledWith(600);
  });

  it("says it closed once, whichever side closed it", async () => {
    const ended = player();
    const byHomePod = await open(ended);
    const closed = vi.fn();
    byHomePod.on("close", closed);
    ended.emit("close", "closed");
    ended.emit("close", "closed");
    expect(closed).toHaveBeenCalledExactlyOnceWith("closed");
    expect(byHomePod.isClosed).toBe(true);

    const local = player();
    const byApp = await open(local);
    byApp.close();
    byApp.close();
    expect(local.close).toHaveBeenCalledOnce();
  });

  it.each([
    [new appleHome.NotAllowed("speaker access"), NotAllowed],
    [new appleHome.Unreachable("gone"), Unreachable],
    [new appleHome.Sleeping("asleep"), PlayerSleeping],
  ])("reads %s on opening as the app's own", async (error, kind) => {
    vi.mocked(appleHome.connectHomePod).mockRejectedValue(error);
    await expect(createBoxes().play(homePod, null)).rejects.toBeInstanceOf(
      kind,
    );
  });
});
