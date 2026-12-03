import { maxBlobBytes } from "@meetsanctum/app-sdk";
import { AirPlayConnection, AppleTV, PlaybackState } from "node-appletv-remote";
import { MRPMessage } from "node-appletv-remote/dist/mrp/messages.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBoxes, errorOf, NotAllowed, Unreachable } from "../src/boxes.js";
import { isHomePodName, kindOf, modelName } from "../src/models.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// node-appletv-remote's errors, which are plain messages, as the app's own, in
// the words it uses and those seen from HomePods.

describe("errorOf", () => {
  it.each([
    // A HomePod whose speaker access doesn't take Sanctum.
    ["HTTP 470 from /pair-pin-start", NotAllowed],
    ["Transient pair-setup M2 error: 2", NotAllowed],
    ["Transient pair-setup M4 error: 2", NotAllowed],
    ["MRP response timed out", Unreachable],
  ])("reads %j", (message, kind) => {
    expect(errorOf(new Error(message))).toBeInstanceOf(kind);
  });

  it("reads a socket that can't connect as unreachable", () => {
    const error = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    });
    expect(errorOf(error)).toBeInstanceOf(Unreachable);
  });

  it.each([
    "M4 missing Proof (error=6)",
    "Transient pair-setup M4 error: none",
    "Transient pair-setup M2 error: 3",
  ])("leaves an unrecognized error as it is: %s", (message) => {
    const error = new Error(message);
    expect(errorOf(error)).toBe(error);
  });
});

// A HomePod's player, through node-appletv-remote with a pairing that needs
// no code.
describe("HomePod player", () => {
  const idle = () =>
    Object.assign(new Error("No now-playing client"), { errorCode: 35 });

  function open() {
    return createBoxes().play(
      {
        deviceId: "56:65:4C:D2:B4:B9",
        name: "Office",
        model: "AudioAccessory5,1",
        address: "192.0.2.10",
        airplayPort: 7000,
      },
      null,
    );
  }

  it("rejects a timeout on the initial snapshot", async () => {
    vi.spyOn(AirPlayConnection.prototype, "connect").mockResolvedValue(
      undefined,
    );
    vi.spyOn(AppleTV.prototype, "getState").mockRejectedValue(
      new Error("MRP response timed out"),
    );
    await expect(open()).rejects.toBeInstanceOf(Unreachable);
  });

  it("opens an idle TV without an active player", async () => {
    vi.spyOn(AirPlayConnection.prototype, "connect").mockResolvedValue(
      undefined,
    );
    vi.spyOn(AppleTV.prototype, "getState").mockRejectedValue(idle());
    const player = await open();
    try {
      expect(player.playing.state).toBe("unknown");
    } finally {
      player.close();
    }
  });

  it("reads the initial volume, reports changes, and sends an absolute volume command", async () => {
    let transport!: AirPlayConnection;
    vi.spyOn(AirPlayConnection.prototype, "connect").mockImplementation(
      async function (this: AirPlayConnection) {
        transport = this;
        this.emit("mrp-message", {
          type: 15, // DeviceInfo
          ".deviceInfoMessage": { deviceUID: "speaker" },
        });
      },
    );
    vi.spyOn(AppleTV.prototype, "getState").mockImplementation(async function (
      this: AppleTV,
    ) {
      this.volume = 41.2;
      throw idle();
    });
    const send = vi
      .spyOn(AirPlayConnection.prototype, "sendMRPMessage")
      .mockResolvedValue(undefined);
    const player = await open();
    try {
      expect(player.volume).toBe(41.2);
      const changed = vi.fn();
      player.on("change", changed);
      transport.emit("mrp-message", {
        type: 52, // VolumeDidChange
        ".volumeDidChangeMessage": { outputDeviceUID: "speaker", volume: 0.5 },
      });
      expect(changed).toHaveBeenCalledOnce();
      expect(player.volume).toBe(50);

      await player.setVolume(75);
      expect(send).toHaveBeenCalledOnce();
      expect(await MRPMessage.decode(send.mock.calls[0]![0])).toMatchObject({
        ".setVolumeMessage": { outputDeviceUID: "speaker", volume: 0.75 },
      });
    } finally {
      player.close();
    }
  });

  it.each([
    ["com.apple.TVWatchList", "playing"],
    ["com.plexapp.plex", "paused"],
  ])(
    "reads zero-rate Playing from %s as %s",
    async (bundleIdentifier, state) => {
      vi.spyOn(AirPlayConnection.prototype, "connect").mockImplementation(
        async function (this: AirPlayConnection) {
          this.emit("mrp-message", {
            type: 47, // SetNowPlayingPlayer
            ".setNowPlayingPlayerMessage": {
              playerPath: {
                client: { bundleIdentifier },
                player: { identifier: "player" },
              },
            },
          });
          this.emit("mrp-message", {
            type: 4, // SetState
            ".setStateMessage": {
              playerPath: {
                client: { bundleIdentifier },
                player: { identifier: "player" },
              },
              playbackState: PlaybackState.Playing,
              nowPlayingInfo: { title: "Episode", playbackRate: 0 },
            },
          });
        },
      );
      const player = await open();
      try {
        expect(player.playing).toMatchObject({ title: "Episode", state });
      } finally {
        player.close();
      }
    },
  );

  it("reports artwork from the selected player and queue item", async () => {
    let transport!: AirPlayConnection;
    vi.spyOn(AirPlayConnection.prototype, "connect").mockImplementation(
      async function (this: AirPlayConnection) {
        transport = this;
      },
    );
    vi.spyOn(AppleTV.prototype, "getState").mockRejectedValue(idle());
    const player = await open();
    const client = { bundleIdentifier: "com.apple.TVWatchList" };
    const path = { client, player: { identifier: "foreground" } };
    try {
      transport.emit("mrp-message", {
        type: 47, // SetNowPlayingPlayer
        ".setNowPlayingPlayerMessage": { playerPath: path },
      });
      transport.emit("mrp-message", {
        type: 4, // SetState
        ".setStateMessage": {
          playerPath: path,
          playbackState: PlaybackState.Playing,
          playbackQueue: {
            location: 1,
            contentItems: [
              {
                identifier: "first",
                metadata: { title: "First", artworkAvailable: false },
              },
              {
                identifier: "second",
                metadata: {
                  title: "Second",
                  artworkAvailable: true,
                  artworkIdentifier: "original",
                },
              },
            ],
          },
        },
      });
      expect(player.playing).toMatchObject({
        title: "Second",
        artwork: true,
        artworkId: "original",
      });
      transport.emit("mrp-message", {
        type: 4, // SetState
        ".setStateMessage": {
          playerPath: { client, player: { identifier: "background" } },
          playbackQueue: {
            contentItems: [{ metadata: { artworkAvailable: false } }],
          },
        },
      });
      transport.emit("mrp-message", {
        type: 56, // UpdateContentItem
        ".updateContentItemMessage": {
          playerPath: path,
          contentItems: [
            { identifier: "first", metadata: { artworkAvailable: false } },
            {
              identifier: "second",
              metadata: { artworkIdentifier: "updated" },
            },
          ],
        },
      });
      expect(player.playing).toMatchObject({
        title: "Second",
        artwork: true,
        artworkId: "updated",
      });
    } finally {
      player.close();
    }
  });

  it("signals a sleep close separately from other closes", async () => {
    let transport!: AirPlayConnection;
    vi.spyOn(AirPlayConnection.prototype, "connect").mockImplementation(
      async function (this: AirPlayConnection) {
        transport = this;
      },
    );
    vi.spyOn(AppleTV.prototype, "getState").mockRejectedValue(idle());
    const player = await open();
    const closed = vi.fn();
    player.on("close", closed);
    transport.emit("mrp-message", {
      type: 38, // SetConnectionState
      ".setConnectionStateMessage": { state: 3 },
    });
    expect(closed).toHaveBeenCalledExactlyOnceWith("sleep");
  });

  it("accepts artwork at the blob limit and discards larger replies", async () => {
    vi.spyOn(AirPlayConnection.prototype, "connect").mockResolvedValue(
      undefined,
    );
    vi.spyOn(AppleTV.prototype, "getState").mockRejectedValue(idle());
    const image = Buffer.alloc(maxBlobBytes + 1);
    image.set([0xff, 0xd8]);
    vi.spyOn(AppleTV.prototype, "requestArtwork")
      .mockResolvedValueOnce(image.subarray(0, maxBlobBytes))
      .mockResolvedValueOnce(image);
    const player = await open();
    try {
      expect((await player.picture())?.data.byteLength).toBe(maxBlobBytes);
      expect(await player.picture()).toBeNull();
    } finally {
      player.close();
    }
  });
});

describe("models", () => {
  it("tells Apple TVs and HomePods from other AirPlay devices", () => {
    expect(kindOf("AppleTV14,1")).toBe("tv");
    expect(kindOf("AppleTV5,3")).toBe("tv");
    expect(kindOf("AppleTV3,2")).toBeNull();
    expect(kindOf("AudioAccessory5,1")).toBe("homepod");
    expect(kindOf("Mac16,10")).toBeNull();
  });

  it("names models as Apple sells them", () => {
    expect(modelName("AppleTV6,2")).toBe("Apple TV 4K");
    expect(modelName("AppleTV99,1")).toBe("Apple TV");
    expect(modelName("AudioAccessory6,1")).toBe("HomePod (2nd generation)");
    expect(modelName("AudioAccessory11,1")).toBe(
      "HomePod mini (2nd generation)",
    );
    expect(isHomePodName(modelName("AudioAccessory11,1"))).toBe(true);
    expect(isHomePodName(modelName("AppleTV14,1"))).toBe(false);
  });
});
