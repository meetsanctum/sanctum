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

const keys = {
  clientId: "sanctum.example.client",
  clientLTSK: "11".repeat(32),
  clientLTPK: "22".repeat(32),
  serverLTPK: "33".repeat(32),
  serverId: "sanctum.example.box",
};

const airplayKeys = { ...keys, service: "airplay" } as const;
const companionKeys = { ...keys, service: "companion" } as const;

function pairing<Service extends appleHome.PairingService>(service: Service) {
  return {
    finish: vi.fn(async () => ({ ...keys, service })),
    close: vi.fn(),
  };
}

describe("pairing an Apple TV", () => {
  it("pairs AirPlay at the TV's AirPlay port and keeps the service on its keys", async () => {
    const setup = pairing("airplay");
    vi.mocked(appleHome.pairAirPlay).mockResolvedValue(setup);
    const open = await createBoxes().pairAirPlay(tv);
    expect(appleHome.pairAirPlay).toHaveBeenCalledWith({
      address: "192.0.2.20",
      port: 7000,
    });
    expect(await open.finish("1234")).toEqual(airplayKeys);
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

  it("reads a wrong AirPlay code as the app's own error", async () => {
    vi.mocked(appleHome.pairAirPlay).mockResolvedValue({
      finish: vi.fn().mockRejectedValue(new appleHome.WrongCode("wrong")),
      close: vi.fn(),
    });
    const open = await createBoxes().pairAirPlay(tv);
    await expect(open.finish("0000")).rejects.toBeInstanceOf(WrongCode);
  });

  it("reads an expired Companion code as the app's own error", async () => {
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
    const connected = await createBoxes().connect(tv, companionKeys);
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
    expect(changed).toHaveBeenCalledOnce();

    await connected.volumeUp();
    expect(opened.volumeUp).toHaveBeenCalled();
    opened.emit("close");
    connected.close();
    expect(closed).toHaveBeenCalledOnce();
    expect(opened.close).not.toHaveBeenCalled();
  });

  it("closes the underlying Companion link and reports local closure once", async () => {
    const opened = link();
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, companionKeys);
    const closed = vi.fn();
    connected.on("close", closed);
    connected.close();
    connected.close();
    opened.emit("close");
    expect(opened.close).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("reads keys the TV no longer knows as a lost pairing", async () => {
    vi.mocked(appleHome.connectCompanion).mockRejectedValue(
      new appleHome.PairingLost("unknown keys"),
    );
    await expect(
      createBoxes().connect(tv, companionKeys),
    ).rejects.toBeInstanceOf(PairingLost);
  });

  it("reads a TV that can't be reached on a button as unreachable", async () => {
    const opened = link();
    opened.wake.mockRejectedValue(new appleHome.Unreachable("gone"));
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(
      opened as unknown as appleHome.Link,
    );
    const connected = await createBoxes().connect(tv, companionKeys);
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
    return createBoxes().play(tv, airplayKeys);
  }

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
  });

  it("reports the latest playback when the player changes", async () => {
    const opened = player();
    const connected = await open(opened);
    const changed = vi.fn(() => connected.playing);
    connected.on("change", changed);
    opened.playing = {
      ...playing,
      state: "paused",
      rate: 0,
      title: "New track",
    };
    opened.emit("change");
    expect(changed).toHaveBeenCalledOnce();
    expect(changed).toHaveReturnedWith(
      expect.objectContaining({ state: "paused", title: "New track" }),
    );
  });

  it("forwards playback commands and preserves their availability", async () => {
    const opened = player();
    const connected = await open(opened);
    expect(connected.can("pause")).toBe("yes");
    expect(connected.can("seek")).toBe("no");
    await connected.send("next");
    expect(opened.send).toHaveBeenCalledWith("next");
  });

  it("says it's closed when the TV ends it and when the app closes it", async () => {
    const ended = player();
    const byTv = await open(ended);
    expect(byTv.isClosed).toBe(false);
    ended.emit("close", "closed");
    expect(byTv.isClosed).toBe(true);

    const opened = player();
    const byApp = await open(opened);
    const closed = vi.fn(() => byApp.isClosed);
    byApp.on("close", closed);
    byApp.close();
    byApp.close();
    opened.emit("close", "sleep");
    expect(byApp.isClosed).toBe(true);
    expect(opened.close).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledExactlyOnceWith("closed");
    expect(closed).toHaveReturnedWith(true);
  });

  it("asks for a picture 600 px wide and keeps one up to the blob limit", async () => {
    const atLimit = {
      type: "image/jpeg" as const,
      data: new Uint8Array(maxBlobBytes + 16).subarray(8, maxBlobBytes + 8),
    };
    const opened = player(atLimit);
    const connected = await open(opened);
    atLimit.data[0] = 42;
    const picture = await connected.picture();
    expect(picture).toEqual(atLimit);
    expect(picture?.data.buffer.byteLength).toBe(maxBlobBytes);
    atLimit.data[0] = 0;
    expect(picture?.data[0]).toBe(42);
    expect(opened.picture).toHaveBeenCalledWith(600);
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
    await expect(createBoxes().play(tv, airplayKeys)).rejects.toBeInstanceOf(
      kind,
    );
  });

  it("passes a refusal from the playing app on as it is", async () => {
    const opened = player();
    const refused = new appleHome.Refused("request timeout");
    opened.send.mockRejectedValue(refused);
    const connected = await open(opened);
    await expect(connected.send("next")).rejects.toBe(refused);
  });
});
