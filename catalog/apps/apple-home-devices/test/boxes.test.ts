import { once } from "node:events";
import { createServer, Socket } from "node:net";

import { maxBlobBytes } from "@meetsanctum/app-sdk";
import {
  AirPlayConnection,
  AppleTV,
  CompanionConnection,
  CompanionPairSetup,
  encodeFrame,
  FrameType,
  PlaybackState,
  PowerState,
  opackEncode,
} from "node-appletv-remote";
import { MRPMessage } from "node-appletv-remote/dist/mrp/messages.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  checkEveryMs,
  clientDeviceIdOf,
  CodeExpired,
  createBoxes,
  errorOf,
  NotAllowed,
  PairingLost,
  Unreachable,
  WrongCode,
} from "../src/boxes.js";
import { isHomePodName, kindOf, modelName } from "../src/models.js";
import { FakeBox } from "./fake-boxes.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// The library's errors, which are plain messages, as the app's own, in the
// words node-appletv-remote 0.5.0 uses and those seen from the TVs.

describe("errorOf", () => {
  it.each([
    ["M4 missing Proof (error=2)", WrongCode],
    ["Companion PS M4 missing Proof (error=2)", WrongCode],
    ["Companion pair-verify M4 error: 2", PairingLost],
    ["Companion server signature verification failed", PairingLost],
    [
      "Apple TV ended pairing: the PIN expired (it shows for about 35 seconds); start pairing again",
      CodeExpired,
    ],
    ["HTTP 470 from /pair-pin-start", NotAllowed],
    ["HTTP 403 from /pair-pin-start", NotAllowed],
    // A HomePod whose speaker access doesn't take Sanctum.
    ["Transient pair-setup M2 error: 2", NotAllowed],
    ["Transient pair-setup M4 error: 2", NotAllowed],
    ["Companion PS timeout waiting for response frame", Unreachable],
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

  it("takes an AirPlay verification refusal as a lost pairing", () => {
    expect(errorOf(new Error("Pair-verify M4 error: 2"))).toBeInstanceOf(
      PairingLost,
    );
  });
});

async function remote(protocol: "airplay" | "companion") {
  const box = new FakeBox({ deviceId: "6E:D2:21:38:B4:95", name: "TV" });
  const keys = await box.pair(protocol).finish(box.code(protocol));
  const endpoint = {
    deviceId: box.deviceId,
    name: box.name,
    model: box.model,
    address: box.address,
    airplayPort: 7000,
    companionAddress: box.address,
    companionPort: 49153,
  };
  return { endpoint, keys };
}

describe("Companion connection", () => {
  const powerTimeout = new Error(
    "Companion request timeout: FetchAttentionState",
  );

  async function connect() {
    const { endpoint, keys } = await remote("companion");
    return createBoxes().connect(endpoint, keys);
  }

  it("keeps the link usable when optional requests fail", async () => {
    vi.spyOn(AppleTV.prototype, "connectCompanion").mockImplementation(
      async function (this: AppleTV) {
        this.emit("companionError", new Error("Text input unavailable"));
      },
    );
    vi.spyOn(AppleTV.prototype, "subscribePowerState").mockImplementation(
      () => {},
    );
    vi.spyOn(AppleTV.prototype, "fetchPowerState").mockRejectedValue(
      new Error("Companion FetchAttentionState failed: No request handler"),
    );
    const wake = vi
      .spyOn(AppleTV.prototype, "wake")
      .mockResolvedValue(undefined);
    const link = await connect();
    try {
      expect(link.power).toBe("unknown");
      await link.wake();
      expect(wake).toHaveBeenCalledOnce();
    } finally {
      link.close();
    }
  });

  it("rejects setup if Companion closes while fetching power", async () => {
    vi.spyOn(AppleTV.prototype, "connectCompanion").mockResolvedValue(
      undefined,
    );
    vi.spyOn(AppleTV.prototype, "subscribePowerState").mockImplementation(
      () => {},
    );
    vi.spyOn(AppleTV.prototype, "fetchPowerState").mockImplementation(
      async function (this: AppleTV) {
        this.emit("companionClose");
        throw new Error("Companion connection closed");
      },
    );

    await expect(connect()).rejects.toBeInstanceOf(Unreachable);
  });

  it("gives the box an id of Sanctum's own, the same for the same pairing", async () => {
    const dial = vi
      .spyOn(AppleTV.prototype, "connectCompanion")
      .mockResolvedValue(undefined);
    vi.spyOn(AppleTV.prototype, "subscribePowerState").mockImplementation(
      () => {},
    );
    vi.spyOn(AppleTV.prototype, "fetchPowerState").mockResolvedValue(
      PowerState.Off,
    );
    const { endpoint, keys } = await remote("companion");
    const link = await createBoxes().connect(endpoint, keys);
    link.close();

    const id = dial.mock.calls[0]![2]?.clientDeviceId;
    expect(id).toBe("B2:CF:1E:2D:17:E5");
    expect(id).not.toBe(endpoint.deviceId);
    // Locally administered and unicast, as no maker's address is.
    expect(parseInt(id!.slice(0, 2), 16) & 0x03).toBe(0x02);
    expect(clientDeviceIdOf({ ...keys, clientId: "another" })).not.toBe(id);
  });

  it("keeps a link whose power checks have never received a reply", async () => {
    vi.useFakeTimers();
    vi.spyOn(AppleTV.prototype, "connectCompanion").mockResolvedValue(
      undefined,
    );
    vi.spyOn(AppleTV.prototype, "subscribePowerState").mockImplementation(
      () => {},
    );
    const ask = vi
      .spyOn(AppleTV.prototype, "fetchPowerState")
      .mockRejectedValue(powerTimeout);
    const wake = vi
      .spyOn(AppleTV.prototype, "wake")
      .mockResolvedValue(undefined);
    const link = await connect();
    const closed = vi.fn();
    link.on("close", closed);
    try {
      await vi.advanceTimersByTimeAsync(checkEveryMs * 3);
      expect(ask).toHaveBeenCalledTimes(4);
      expect(closed).not.toHaveBeenCalled();
      await link.wake();
      expect(wake).toHaveBeenCalledOnce();

      ask.mockResolvedValueOnce(PowerState.On);
      await vi.advanceTimersByTimeAsync(checkEveryMs * 2);
      expect(closed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(checkEveryMs);
      expect(closed).toHaveBeenCalledOnce();
    } finally {
      link.close();
    }
  });

  it.each([
    ["a power state", PowerState.Off],
    [
      "a TV error",
      new Error("Companion FetchAttentionState failed: request timeout"),
    ],
  ] as const)(
    "clears a missed check when the TV replies with %s",
    async (_, reply) => {
      vi.useFakeTimers();
      vi.spyOn(AppleTV.prototype, "connectCompanion").mockResolvedValue(
        undefined,
      );
      vi.spyOn(AppleTV.prototype, "subscribePowerState").mockImplementation(
        () => {},
      );
      const ask = vi
        .spyOn(AppleTV.prototype, "fetchPowerState")
        .mockRejectedValue(powerTimeout)
        .mockResolvedValueOnce(PowerState.Off)
        .mockRejectedValueOnce(powerTimeout);
      if (reply instanceof Error) ask.mockRejectedValueOnce(reply);
      else ask.mockResolvedValueOnce(reply);
      const link = await connect();
      const closed = vi.fn();
      link.on("close", closed);
      try {
        await vi.advanceTimersByTimeAsync(checkEveryMs * 3);
        expect(ask).toHaveBeenCalledTimes(4);
        expect(closed).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(checkEveryMs);
        expect(closed).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(checkEveryMs * 2);
        expect(ask).toHaveBeenCalledTimes(5);
      } finally {
        link.close();
      }
    },
  );

  it.each([
    ["off", 1],
    ["on", 3],
  ])(
    "keeps a newer sleep event when the TV was %s",
    async (initialPower, initialState) => {
      const status = (state: number) =>
        new Map([["_c", new Map([["state", state]])]]);
      vi.useFakeTimers();
      vi.spyOn(CompanionConnection.prototype, "connect").mockResolvedValue(
        undefined,
      );
      vi.spyOn(CompanionConnection.prototype, "sendMessage").mockImplementation(
        () => {},
      );
      const request = vi
        .spyOn(CompanionConnection.prototype, "sendRequest")
        .mockImplementation(async (id) =>
          id === "FetchAttentionState"
            ? status(initialState)
            : new Map([["_c", new Map()]]),
        );
      const link = await connect();
      const changes: string[] = [];
      link.on("change", () => changes.push(link.power));
      try {
        expect(link.power).toBe(initialPower);
        request.mockImplementationOnce(function (this: CompanionConnection) {
          const reply = Promise.resolve(status(3));
          this.emit("event", {
            identifier: "SystemStatus",
            data: status(1),
          });
          return reply;
        });
        await vi.advanceTimersByTimeAsync(checkEveryMs);
        expect(link.power).toBe("off");
        expect(changes).toEqual(initialPower === "on" ? ["off"] : []);

        request.mockResolvedValueOnce(status(3));
        await vi.advanceTimersByTimeAsync(checkEveryMs);
        expect(link.power).toBe("on");
      } finally {
        link.close();
      }
    },
  );
});

describe("node-appletv-remote's Companion, as patched", () => {
  it("names the client by the id it's given", async () => {
    vi.spyOn(CompanionConnection.prototype, "connect").mockResolvedValue(
      undefined,
    );
    const request = vi
      .spyOn(CompanionConnection.prototype, "sendRequest")
      .mockResolvedValue(new Map());
    vi.spyOn(CompanionConnection.prototype, "sendMessage").mockImplementation(
      () => {},
    );
    const { endpoint, keys } = await remote("companion");
    const tv = new AppleTV({ ...endpoint, port: endpoint.airplayPort });
    const credentials = {
      clientId: keys.clientId,
      clientLTSK: Buffer.from(keys.clientLTSK, "hex"),
      clientLTPK: Buffer.from(keys.clientLTPK, "hex"),
      serverLTPK: Buffer.from(keys.serverLTPK, "hex"),
      serverId: keys.serverId,
    };
    try {
      await tv.connectCompanion(credentials, 49153, {
        clientDeviceId: "02:AB:CD:EF:01:23",
      });
    } finally {
      await tv.close();
    }

    const info = request.mock.calls.find(([id]) => id === "_systemInfo")?.[1];
    expect(info?.get("_i")).toBe("02abcdef0123");
    expect(info?.get("_pubID")).toBe("02:AB:CD:EF:01:23");
  });

  it("enables TCP keepalive and closes the link when the TV resets the socket", async () => {
    const keepAlive = vi.spyOn(Socket.prototype, "setKeepAlive");
    vi.spyOn(
      CompanionConnection.prototype as unknown as {
        pairVerify(): Promise<void>;
      },
      "pairVerify",
    ).mockResolvedValue(undefined);
    vi.spyOn(CompanionConnection.prototype, "sendRequest").mockResolvedValue(
      new Map([["_c", new Map()]]),
    );
    vi.spyOn(CompanionConnection.prototype, "sendMessage").mockImplementation(
      () => {},
    );
    const { endpoint, keys } = await remote("companion");
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    const peer = once(server, "connection") as Promise<[Socket]>;
    try {
      const link = await createBoxes().connect(
        { ...endpoint, companionAddress: "127.0.0.1", companionPort: port },
        keys,
      );
      try {
        expect(keepAlive).toHaveBeenCalledWith(true, 10_000);
        const closed = vi.fn();
        link.on("close", closed);
        const [socket] = await peer;
        socket.resetAndDestroy();
        await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
      } finally {
        link.close();
      }
    } finally {
      server.close();
    }
  });
});

describe("AirPlay player", () => {
  const idle = () =>
    Object.assign(new Error("No now-playing client"), { errorCode: 35 });

  async function open() {
    const { endpoint, keys } = await remote("airplay");
    return createBoxes().play(endpoint, keys);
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
    const { endpoint } = await remote("airplay");
    const player = await createBoxes().play(
      { ...endpoint, model: "AudioAccessory5,1" },
      null,
    );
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

it("starts Companion pairing when an empty acknowledgement precedes M2", async () => {
  // Stand in for the socket while running the library's real frame reader.
  type Reader = {
    buffer: Buffer;
    openSocket(): Promise<void>;
    writeFrame(): void;
    processFrames(): void;
  };
  const reader = CompanionPairSetup.prototype as unknown as Reader;
  vi.spyOn(reader, "openSocket").mockResolvedValue(undefined);
  vi.spyOn(reader, "writeFrame").mockImplementation(function (this: Reader) {
    const tlv = Buffer.concat([
      Buffer.from([6, 1, 2]),
      Buffer.from([2, 16]),
      Buffer.alloc(16, 1),
      Buffer.from([3, 255]),
      Buffer.alloc(255, 2),
      Buffer.from([3, 129]),
      Buffer.alloc(129, 2),
    ]);
    queueMicrotask(() => {
      this.buffer = encodeFrame(0x01 as FrameType, Buffer.alloc(0));
      this.processFrames();
      this.buffer = encodeFrame(
        FrameType.PS_Next,
        opackEncode(new Map([["_pd", tlv]])),
      );
      this.processFrames();
    });
  });

  const pairing = new CompanionPairSetup("127.0.0.1", 49153);
  try {
    await expect(pairing.start()).resolves.toBeUndefined();
  } finally {
    pairing.destroy();
  }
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
