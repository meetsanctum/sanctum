import { EventEmitter } from "node:events";

import { maxBlobBytes } from "@meetsanctum/app-sdk";
import * as appleHome from "@meetsanctum/apple-home-connect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CodeExpired,
  createBoxes,
  NotAllowed,
  PairingLost,
  PlayerSleeping,
  Unreachable,
  WrongCode,
  type Endpoint,
  type Keys,
} from "../src/boxes.js";

// Apple TVs go through apple-home-connect: what the app keeps and gets, as
// the library takes and gives it.

vi.mock("@meetsanctum/apple-home-connect", async (original) => ({
  ...(await original<typeof appleHome>()),
  pairAirPlay: vi.fn(),
  pairCompanion: vi.fn(),
  connectCompanion: vi.fn(),
  connectPlayer: vi.fn(),
}));

afterEach(() => {
  vi.resetAllMocks();
});

const tv: Endpoint = {
  deviceId: "6E:D2:21:38:B4:95",
  name: "Living Room",
  model: "AppleTV14,1",
  address: "192.0.2.20",
  airplayPort: 7000,
  companionAddress: "192.0.2.21",
  companionPort: 49153,
};

const keys: Keys = {
  clientId: "sanctum.example.client",
  clientLTSK: "11".repeat(32),
  clientLTPK: "22".repeat(32),
  serverLTPK: "33".repeat(32),
  serverId: "sanctum.example.box",
};

function pairing<Service extends appleHome.PairingService>(service: Service) {
  return {
    finish: vi.fn(async () => ({ ...keys, service })),
    close: vi.fn(),
  };
}

describe("pairing an Apple TV", () => {
  it("pairs AirPlay at the TV's AirPlay port and keeps the keys as before", async () => {
    const setup = pairing("airplay");
    vi.mocked(appleHome.pairAirPlay).mockResolvedValue(setup);
    const open = await createBoxes().pairAirPlay(tv);
    expect(appleHome.pairAirPlay).toHaveBeenCalledWith({
      address: "192.0.2.20",
      port: 7000,
    });
    expect(await open.finish("1234")).toEqual(keys);
    expect(setup.finish).toHaveBeenCalledWith("1234");
  });

  it("pairs Companion at the TV's Companion port, naming Sanctum", async () => {
    const setup = pairing("companion");
    vi.mocked(appleHome.pairCompanion).mockResolvedValue(setup);
    const open = await createBoxes().pairCompanion(tv);
    expect(appleHome.pairCompanion).toHaveBeenCalledWith(
      { address: "192.0.2.21", port: 49153 },
      { name: "Sanctum" },
    );
    open.close();
    expect(setup.close).toHaveBeenCalled();
  });

  it.each([
    [new appleHome.WrongCode("wrong"), WrongCode],
    [new appleHome.CodeExpired("expired"), CodeExpired],
  ])("reads %s as the app's own", async (error, kind) => {
    vi.mocked(appleHome.pairAirPlay).mockResolvedValue({
      finish: vi.fn().mockRejectedValue(error),
      close: vi.fn(),
    });
    const open = await createBoxes().pairAirPlay(tv);
    await expect(open.finish("0000")).rejects.toBeInstanceOf(kind);
  });

  it("reads an expired Companion code as the app's own", async () => {
    vi.mocked(appleHome.pairCompanion).mockResolvedValue({
      finish: vi.fn().mockRejectedValue(new appleHome.CodeExpired("expired")),
      close: vi.fn(),
    });
    const open = await createBoxes().pairCompanion(tv);
    await expect(open.finish("1234")).rejects.toBeInstanceOf(CodeExpired);
  });

  it("reads a TV whose AirPlay access allows no pairing as not allowed", async () => {
    vi.mocked(appleHome.pairAirPlay).mockRejectedValue(
      new appleHome.NotAllowed("access"),
    );
    await expect(createBoxes().pairAirPlay(tv)).rejects.toBeInstanceOf(
      NotAllowed,
    );
  });
});

/** A link or player as the library gives it. */
function fakeOf<T extends object>(fields: T) {
  return Object.assign(new EventEmitter(), fields);
}

describe("an Apple TV's Companion link", () => {
  function link() {
    return fakeOf({
      power: "on" as const,
      volume: "available" as const,
      controls: 3,
      wake: vi.fn(async () => {}),
      sleep: vi.fn(async () => {}),
      volumeUp: vi.fn(async () => {}),
      volumeDown: vi.fn(async () => {}),
      close: vi.fn(),
    });
  }

  it("connects with the Companion keys at the Companion address, with the TV's name and model", async () => {
    const opened = link();
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, keys);
    expect(appleHome.connectCompanion).toHaveBeenCalledWith(
      {
        address: "192.0.2.21",
        port: 49153,
        name: "Living Room",
        model: "AppleTV14,1",
      },
      { ...keys, service: "companion" },
    );
    expect(connected.power).toBe("on");
    expect(connected.volume).toBe("available");
    expect(connected.controls).toBe(3);

    const changed = vi.fn();
    const closed = vi.fn();
    connected.on("change", changed).on("close", closed);
    opened.emit("change");
    opened.emit("close");
    expect(changed).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();

    await connected.volumeUp();
    expect(opened.volumeUp).toHaveBeenCalled();
  });

  it("says it closed once, whichever side closed it", async () => {
    const opened = link();
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, keys);
    const closed = vi.fn();
    connected.on("close", closed);
    connected.close();
    connected.close();
    opened.emit("close");
    expect(opened.close).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("passes a refusal from the TV on as it is, whatever its words", async () => {
    const opened = link();
    const refused = new appleHome.Refused("Companion request timeout");
    opened.sleep.mockRejectedValue(refused);
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, keys);
    await expect(connected.sleep()).rejects.toBe(refused);
  });

  it("reads keys the TV no longer knows as a lost pairing", async () => {
    vi.mocked(appleHome.connectCompanion).mockRejectedValue(
      new appleHome.PairingLost("unknown keys"),
    );
    await expect(createBoxes().connect(tv, keys)).rejects.toBeInstanceOf(
      PairingLost,
    );
  });

  it("reads a TV that can't be reached on a button as unreachable", async () => {
    const opened = link();
    opened.wake.mockRejectedValue(new appleHome.Unreachable("gone"));
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, keys);
    await expect(connected.wake()).rejects.toBeInstanceOf(Unreachable);
  });
});

describe("an Apple TV's player", () => {
  const playing: appleHome.Playing = {
    state: "playing",
    rate: 1,
    app: { id: "com.apple.TVWatchList", name: "TV" },
    title: "12 12 12",
    artist: "",
    album: "",
    series: "",
    season: 1,
    episode: 2,
    kind: "video",
  };

  function player(picture: appleHome.Picture | null = null) {
    return fakeOf({
      power: "on" as const,
      playing,
      can: vi.fn((command: appleHome.PlayerCommand) =>
        command === "pause" ? "yes" : "no",
      ),
      send: vi.fn(async () => {}),
      picture: vi.fn(async () => picture),
      close: vi.fn(),
    });
  }

  async function open(opened = player()) {
    vi.mocked(appleHome.connectPlayer).mockResolvedValue(
      opened as unknown as appleHome.Player,
    );
    return createBoxes().play(tv, keys);
  }

  it("plays a TV app trailer at rate 1 until the TV reports a new pause", async () => {
    // Feed the installed player decoded reports in place of an AirPlay session.
    const {
      MrpPlayer,
    }: { MrpPlayer: new (session: EventEmitter) => appleHome.Player } =
      await import(
        new URL(
          "./mrp/player.js",
          import.meta.resolve("@meetsanctum/apple-home-connect"),
        ).href
      );
    const session = fakeOf({ close() {} });
    vi.mocked(appleHome.connectPlayer).mockResolvedValue(
      new MrpPlayer(session),
    );
    const connected = await createBoxes().play(tv, keys);

    function report(timestamp: number | undefined, rate?: number) {
      session.emit("message", {
        type: 4, // SetState
        ".setStateMessage": {
          playerPath: { client: { bundleIdentifier: "com.apple.TVWatchList" } },
          playbackState: 2, // Paused
          playbackStateTimestamp: timestamp,
          nowPlayingInfo:
            rate === undefined ? undefined : { playbackRate: rate },
        },
      });
    }

    try {
      report(1000, 1);
      expect(connected.playing.state).toBe("playing");
      report(1000);
      expect(connected.playing.state).toBe("playing");
      report(undefined);
      expect(connected.playing.state).toBe("playing");
      report(1005);
      expect(connected.playing.state).toBe("paused");
      report(1005, 1);
      expect(connected.playing.state).toBe("playing");
      report(1005, 0);
      expect(connected.playing.state).toBe("paused");
    } finally {
      connected.close();
    }
  });

  it("opens with the AirPlay keys at the AirPlay address, naming Sanctum", async () => {
    const opened = player();
    const connected = await open(opened);
    expect(appleHome.connectPlayer).toHaveBeenCalledWith(
      { address: "192.0.2.20", port: 7000 },
      { ...keys, service: "airplay" },
      { name: "Sanctum" },
    );
    const { rate: _rate, ...shown } = playing;
    expect(connected.playing).toEqual(shown);
    expect(connected.power).toBe("on");

    const closed = vi.fn();
    connected.on("close", closed);
    opened.emit("close", "sleep");
    expect(closed).toHaveBeenCalledWith("sleep");

    expect(connected.can("pause")).toBe("yes");
    expect(connected.can("seek")).toBe("no");
    await connected.send("seek", 30);
    expect(opened.send).toHaveBeenCalledWith("seek", 30);
  });

  it("reports what plays now when the TV says it changed", async () => {
    const opened = player();
    const connected = await open(opened);
    const changed = vi.fn(() => connected.playing);
    connected.on("change", changed);
    opened.playing = { ...playing, state: "paused", rate: 0 };
    opened.emit("change");
    expect(changed).toHaveReturnedWith(
      expect.objectContaining({ state: "paused", title: "12 12 12" }),
    );
  });

  it("says it's closed when the TV ends it and when the app closes it", async () => {
    const ended = player();
    const byTv = await open(ended);
    expect(byTv.isClosed).toBe(false);
    ended.emit("close", "closed");
    expect(byTv.isClosed).toBe(true);

    const local = player();
    const byApp = await open(local);
    const closed = vi.fn();
    byApp.on("close", closed);
    byApp.close();
    byApp.close();
    expect(byApp.isClosed).toBe(true);
    expect(local.close).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledExactlyOnceWith("closed");
  });

  it("has no volume level: an Apple TV's goes in steps over Companion", async () => {
    const connected = await open();
    expect(connected.volume).toBeNull();
    await expect(connected.setVolume(40)).rejects.toThrow();
  });

  it("asks for a picture 600 px wide and keeps one up to the blob limit", async () => {
    const atLimit = {
      type: "image/jpeg" as const,
      data: new Uint8Array(maxBlobBytes),
    };
    atLimit.data.set([0xff, 0xd8]);
    const opened = player(atLimit);
    const connected = await open(opened);
    // Its size and first bytes: a deep comparison of the whole picture is
    // slow enough to time out on a busy runner.
    const picture = await connected.picture();
    expect(picture?.type).toBe("image/jpeg");
    expect(picture?.data.byteLength).toBe(maxBlobBytes);
    expect([...picture!.data.subarray(0, 2)]).toEqual([0xff, 0xd8]);
    expect(opened.picture).toHaveBeenCalledWith(600);
  });

  it("keeps a copy of a picture, not the reply it came in", async () => {
    const reply = new Uint8Array(1024);
    reply.set([0xff, 0xd8], 100);
    const connected = await open(
      player({ type: "image/jpeg", data: reply.subarray(100, 200) }),
    );
    const picture = await connected.picture();
    expect(picture?.data.byteLength).toBe(100);
    expect(picture?.data.buffer.byteLength).toBe(100);
    expect([...picture!.data.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("drops a picture over the blob limit", async () => {
    const connected = await open(
      player({ type: "image/jpeg", data: new Uint8Array(maxBlobBytes + 1) }),
    );
    expect(await connected.picture()).toBeNull();
  });

  it.each([
    [new appleHome.Sleeping("asleep"), PlayerSleeping],
    [new appleHome.PairingLost("unknown keys"), PairingLost],
    [new appleHome.Unreachable("gone"), Unreachable],
  ])("reads %s on opening as the app's own", async (error, kind) => {
    vi.mocked(appleHome.connectPlayer).mockRejectedValue(error);
    await expect(createBoxes().play(tv, keys)).rejects.toBeInstanceOf(kind);
  });

  it("passes a refusal from the playing app on as it is", async () => {
    const opened = player();
    const refused = new appleHome.Refused("not now");
    opened.send.mockRejectedValue(refused);
    const connected = await open(opened);
    await expect(connected.send("next")).rejects.toBe(refused);
  });
});
