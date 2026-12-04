import { EventEmitter } from "node:events";

import * as appleHome from "@meetsanctum/apple-home-connect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBoxes, type Endpoint } from "../src/boxes.js";

// Apple TVs and HomePods go through apple-home-connect: where the app asks
// it to connect, with which keys and under which name, and what it hands
// back, as the library gives it.

vi.mock("@meetsanctum/apple-home-connect", async (original) => ({
  ...(await original<typeof appleHome>()),
  pairAirPlay: vi.fn(),
  pairCompanion: vi.fn(),
  connectCompanion: vi.fn(),
  connectPlayer: vi.fn(),
  connectHomePod: vi.fn(),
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

const homePod = {
  deviceId: "56:65:4C:D2:B4:B9",
  name: "Office",
  model: "AudioAccessory5,1",
  address: "192.0.2.10",
  airplayPort: 7000,
};

// Keys as a box's secret keeps them from before the library named their
// service.
const keys = {
  clientId: "sanctum.example.client",
  clientLTSK: "11".repeat(32),
  clientLTPK: "22".repeat(32),
  serverLTPK: "33".repeat(32),
  serverId: "sanctum.example.box",
};

const opened = () => Object.assign(new EventEmitter(), { close: vi.fn() });

describe("pairing an Apple TV", () => {
  it("pairs AirPlay at the TV's AirPlay port", async () => {
    const setup = { finish: vi.fn(), close: vi.fn() };
    vi.mocked(appleHome.pairAirPlay).mockResolvedValue(setup);
    expect(await createBoxes().pairAirPlay(tv)).toBe(setup);
    expect(appleHome.pairAirPlay).toHaveBeenCalledWith({
      address: "192.0.2.20",
      port: 7000,
    });
  });

  it("pairs Companion at the TV's Companion port, naming Sanctum", async () => {
    const setup = { finish: vi.fn(), close: vi.fn() };
    vi.mocked(appleHome.pairCompanion).mockResolvedValue(setup);
    expect(await createBoxes().pairCompanion(tv)).toBe(setup);
    expect(appleHome.pairCompanion).toHaveBeenCalledWith(
      { address: "192.0.2.21", port: 49153 },
      { name: "Sanctum" },
    );
  });
});

describe("connecting", () => {
  it("opens an Apple TV's Companion link with its keys at the Companion address, with the TV's name and model", async () => {
    const link = opened() as unknown as appleHome.Link;
    vi.mocked(appleHome.connectCompanion).mockResolvedValue(link);
    expect(await createBoxes().connect(tv, keys)).toBe(link);
    expect(appleHome.connectCompanion).toHaveBeenCalledWith(
      {
        address: "192.0.2.21",
        port: 49153,
        name: "Living Room",
        model: "AppleTV14,1",
      },
      keys,
    );
  });

  it("opens an Apple TV's player with AirPlay's keys at the AirPlay address, naming Sanctum", async () => {
    const player = opened() as unknown as appleHome.Player;
    vi.mocked(appleHome.connectPlayer).mockResolvedValue(player);
    expect(await createBoxes().play(tv, keys)).toBe(player);
    expect(appleHome.connectPlayer).toHaveBeenCalledWith(
      { address: "192.0.2.20", port: 7000 },
      keys,
      { name: "Sanctum" },
    );
    expect(appleHome.connectHomePod).not.toHaveBeenCalled();
  });

  it("opens a HomePod's player without keys, naming Sanctum", async () => {
    const player = opened() as unknown as appleHome.Player;
    vi.mocked(appleHome.connectHomePod).mockResolvedValue(player);
    expect(await createBoxes().play(homePod, null)).toBe(player);
    expect(appleHome.connectHomePod).toHaveBeenCalledWith(
      { address: "192.0.2.10", port: 7000 },
      { name: "Sanctum" },
    );
    expect(appleHome.connectPlayer).not.toHaveBeenCalled();
  });

  it("passes the library's errors on as they are", async () => {
    const lost = new appleHome.PairingLost("unknown keys");
    vi.mocked(appleHome.connectCompanion).mockRejectedValue(lost);
    await expect(createBoxes().connect(tv, keys)).rejects.toBe(lost);
  });
});
