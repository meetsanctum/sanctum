import { createServer, type Server, type Socket } from "node:net";

import {
  NotAllowed,
  PairingLost,
  WrongCode,
  type Link,
  type Player,
  type PlayerCommand,
} from "@meetsanctum/apple-home-connect";

import { parseHTTPMessage } from "../node_modules/@meetsanctum/apple-home-connect/dist/airplay/http-message.js";
import { CompanionSession } from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/companion-session.js";
import {
  encodeFrame,
  FrameType,
  parseFrames,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/framing.js";
import {
  opackDecode,
  opackEncode,
  type OpackDict,
  type OpackValue,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/opack.js";
import {
  ConnectionState,
  MessageType,
  MRPMessage,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/mrp/messages.js";
import type { ProtocolMessage } from "../node_modules/@meetsanctum/apple-home-connect/dist/mrp/types.js";
import {
  MediaSubType,
  MediaType,
  PlaybackState,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/now-playing-info.js";
import { Command } from "../node_modules/@meetsanctum/apple-home-connect/dist/supported-command.js";
import { hkdfSha512 } from "../node_modules/@meetsanctum/apple-home-connect/dist/util/crypto.js";
import {
  buildDataStreamFrame,
  parseDataStreamFrame,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/data-stream.js";
import { HAPSession } from "../node_modules/@meetsanctum/apple-home-connect/dist/util/hap-session.js";
import {
  parsePlist,
  writePlist,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/plist.js";

import type { Boxes, Endpoint } from "../src/boxes.js";
import { createFakeBoxes, type FakeBox } from "./fake-boxes.js";
import {
  isTransient,
  PairingServer,
  refusal,
  stepOf,
  type Step,
} from "./pairing-server.js";

// A fake box on this computer's network: it speaks Companion and AirPlay as an
// Apple TV or HomePod does, in front of the same fake box the tests have in
// this process. So a test drives the box as it always does, and the app goes
// through the library, sockets and encryption to it. The protocols' side is
// ported from apple-home-connect's own tests.

/** The ports a box names for its channels, which the app may reach. */
export async function listen(server: Server) {
  for (;;) {
    const port = 49152 + Math.floor(Math.random() * 16384);
    const isFree = await new Promise<boolean>((resolve) => {
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => resolve(true));
    });
    if (isFree) return port;
  }
}

/** Reads a socket's bytes in order, dropping it when one isn't understood. */
function read(socket: Socket, take: (bytes: Buffer) => Promise<void> | void) {
  let queue = Promise.resolve();
  socket.on("error", () => {});
  socket.on("data", (bytes: Buffer) => {
    queue = queue.then(() => take(bytes)).catch(() => void socket.destroy());
  });
}

/** Opens what is sealed, and hands on the plain bytes not yet used. */
function reader(session: HAPSession, take: (plain: Buffer) => Buffer) {
  let sealed: Buffer = Buffer.alloc(0);
  let plain: Buffer = Buffer.alloc(0);
  return (bytes: Buffer) => {
    const { plaintext, rest } = session.decryptAvailable(
      Buffer.concat([sealed, bytes]),
    );
    sealed = rest;
    plain = take(Buffer.concat([plain, plaintext]));
  };
}

const buttons = new Map<unknown, "volumeUp" | "volumeDown" | "sleep" | "wake">([
  [8, "volumeUp"],
  [9, "volumeDown"],
  [12, "sleep"],
  [13, "wake"],
]);

const commands: Record<PlayerCommand, Command> = {
  play: Command.Play,
  pause: Command.Pause,
  stop: Command.Stop,
  next: Command.NextTrack,
  previous: Command.PreviousTrack,
  seek: Command.SeekToPlaybackPosition,
};

const states: Record<string, PlaybackState> = {
  playing: PlaybackState.Playing,
  paused: PlaybackState.Paused,
  stopped: PlaybackState.Stopped,
  seeking: PlaybackState.Seeking,
};

/** Its name for its own output. */
const output = "output";
const appleEpoch = Date.UTC(2001, 0, 1);

/** Only the fields that say something. */
const said = <T extends object>(fields: T) =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as T;

export class NetworkBox {
  readonly #pairing: PairingServer;
  readonly #boxes: Boxes;
  /** Which of the fake box's keys each client has, by the id it gave itself. */
  readonly #clients = new Map<string, string>();
  readonly #sockets = new Set<Socket>();
  readonly #servers: Server[] = [];

  private constructor(readonly box: FakeBox) {
    this.#pairing = new PairingServer(box.deviceId);
    this.#boxes = createFakeBoxes(box).boxes;
  }

  /** Puts the box on the network, where its sightings then say it is. */
  static async open(box: FakeBox) {
    const made = new NetworkBox(box);
    box.address = "127.0.0.1";
    box.airplayPort = await made.#serve((socket) => made.#airplay(socket));
    box.companionPort = await made.#serve((socket) => made.#companion(socket));
    return made;
  }

  async close() {
    for (const socket of this.#sockets) socket.destroy();
    await Promise.all(
      this.#servers.map(
        (server) => new Promise((resolve) => server.close(resolve)),
      ),
    );
  }

  #serve(accept: (socket: Socket) => void) {
    const server = createServer((socket) => {
      this.#sockets.add(socket);
      socket.on("close", () => this.#sockets.delete(socket));
      accept(socket);
    });
    this.#servers.push(server);
    return listen(server);
  }

  #endpoint(): Endpoint {
    const { deviceId, name, model, address, airplayPort, companionPort } =
      this.box;
    return {
      ...{ deviceId, name, model, address, airplayPort },
      ...{ companionAddress: address, companionPort },
    };
  }

  /** Shows a code for a new pairing on this connection. */
  #setup(protocol: "airplay" | "companion", socket: Socket) {
    const pairing = this.box.pair(protocol);
    socket.on("close", () => pairing.close());
    let known = "";
    return this.#pairing.setup(
      pairing.code,
      async (isRight) => {
        try {
          const keys = await pairing.finish(isRight ? pairing.code : "");
          known = keys.clientId;
        } catch (error) {
          if (!(error instanceof WrongCode)) throw error;
        }
      },
      (clientId) => this.#clients.set(clientId, known),
    );
  }

  /** Whether opening something with a client's keys worked, or they are lost. */
  async #opens(clientId: string, open: (keys: never) => Promise<void>) {
    try {
      await open({ clientId: this.#clients.get(clientId) } as never);
      return true;
    } catch (error) {
      if (error instanceof PairingLost) return false;
      throw error;
    }
  }

  #companion(socket: Socket) {
    let waiting: Buffer = Buffer.alloc(0);
    let step: Step | undefined;
    let link: Link | undefined;
    let secret: Buffer | undefined;
    let session: CompanionSession | undefined;
    const send = (message: [string, OpackValue][]) => {
      const bytes = opackEncode(new Map<OpackValue, OpackValue>(message));
      socket.write(session!.encrypt(FrameType.E_OPACK, bytes));
    };
    const event = (name: string, content: [string, OpackValue][]) =>
      send([
        ["_i", name],
        ["_t", 1],
        ["_c", new Map<OpackValue, OpackValue>(content)],
      ]);
    const power = () => (link!.power === "on" ? 3 : 1);
    const tell = () => {
      if (link!.power !== "unknown")
        event("SystemStatus", [["state", power()]]);
      event("_iMC", [["_mcF", this.#controls(link!)]]);
    };

    const pair = async (type: FrameType, body: Buffer) => {
      if (type === FrameType.PS_Start) {
        // As tvOS 27 does, an empty frame before the answer.
        socket.write(encodeFrame(FrameType.PS_Next, Buffer.alloc(0)));
        try {
          step = this.#setup("companion", socket);
        } catch (error) {
          if (error instanceof NotAllowed) return refusal(2, 4);
          throw error;
        }
      } else if (type === FrameType.PV_Start) {
        step = this.#pairing.verify(
          (clientId) =>
            this.#opens(clientId, async (keys) => {
              link = await this.#boxes.connect(this.#endpoint(), keys);
              socket.on("close", () => link!.close());
              link.on("close", () => socket.destroy());
            }),
          (shared) => (secret = shared),
        );
      }
      return step!(body);
    };

    const answer = async (message: OpackDict) => {
      const name = message.get("_i");
      const content = message.get("_c") as OpackDict;
      if (message.get("_t") !== 2) {
        if (name === "_interest") tell();
        return;
      }
      const reply: [string, OpackValue][] = [
        ["_t", 3],
        ["_x", message.get("_x")!],
      ];
      if (name === "FetchAttentionState" && link!.power === "unknown") {
        send([...reply, ["_em", "No request handler"]]);
        return;
      }
      const button = buttons.get(content.get("_hidC"));
      if (button && content.get("_hBtS") === 2) await link![button]();
      const state: [string, OpackValue][] =
        name === "FetchAttentionState" ? [["state", power()]] : [];
      send([...reply, ["_c", new Map<OpackValue, OpackValue>(state)]]);
    };

    read(socket, async (bytes) => {
      waiting = Buffer.concat([waiting, bytes]);
      if (session) {
        while (waiting.length >= 4) {
          const end = 4 + waiting.readUIntBE(1, 3);
          if (waiting.length < end) return;
          const frame = waiting.subarray(0, end);
          waiting = waiting.subarray(end);
          const plain = session.decrypt(
            frame.subarray(0, 4),
            frame.subarray(4),
          );
          await answer(opackDecode(plain) as OpackDict);
        }
        return;
      }
      const { frames, remainder } = parseFrames(waiting);
      waiting = remainder;
      for (const { type, payload } of frames) {
        const body = (opackDecode(payload) as OpackDict).get("_pd") as Buffer;
        const reply = await pair(type, body);
        const next =
          type === FrameType.PS_Start || type === FrameType.PS_Next
            ? FrameType.PS_Next
            : FrameType.PV_Next;
        socket.write(encodeFrame(next, opackEncode(new Map([["_pd", reply]]))));
      }
      if (!secret) return;
      const key = (info: string) => hkdfSha512(secret!, "", info, 32);
      session = new CompanionSession(
        await key("ServerEncrypt-main"),
        await key("ClientEncrypt-main"),
      );
      link!.on("change", tell);
    });
  }

  /** Its media controls' flags, volume steps' among them. */
  #controls({ controls, volume }: Link) {
    if (volume === "unknown") return 0;
    const flags = controls ?? 0;
    if (volume === "available") return flags | 0x100;
    // It says that it takes none only where it says what else it takes.
    return volume === "unavailable" && flags === 0 ? 0x4 : flags;
  }

  #airplay(socket: Socket) {
    let waiting: Buffer = Buffer.alloc(0);
    let step: Step | undefined;
    let player: Player | undefined;
    let secret: Buffer | undefined;
    let isSealed = false;
    const open = async (keys: Parameters<Boxes["play"]>[1]) => {
      player = await this.#boxes.play(this.#endpoint(), keys);
      socket.on("close", () => player!.close());
      // It says that it goes to sleep, before the connection ends.
      player.on("close", (reason) =>
        setTimeout(() => socket.destroy(), reason === "sleep" ? 50 : 0),
      );
    };

    const pair = async (path: string, body: Buffer) => {
      if (path === "/pair-pin-start") {
        step = this.#setup("airplay", socket);
        return Buffer.alloc(0);
      }
      if (stepOf(body) === 1 && isTransient(body)) {
        await open(null);
        step = this.#pairing.transient((key) => (secret = key));
      } else if (stepOf(body) === 1 && path === "/pair-verify") {
        step = this.#pairing.verify(
          (clientId) => this.#opens(clientId, open),
          (shared) => (secret = shared),
        );
      }
      return step!(body);
    };

    /** One request after another, plain until the pairing and sealed then. */
    const requests = async (plain: Buffer, control?: HAPSession) => {
      for (;;) {
        const request = parseHTTPMessage(plain, 1024 * 1024);
        if (!request) return plain;
        plain = plain.subarray(request.totalSize);
        const [method, path] = request.startLine.split(" ");
        let status = 200;
        let body: Buffer = Buffer.alloc(0);
        if (control && method === "SETUP") {
          body = await this.#channel(request.body, secret!, socket, player!);
        } else if (!control) {
          try {
            body = await pair(path!, request.body);
          } catch (error) {
            if (!(error instanceof NotAllowed)) throw error;
            status = 470;
          }
        }
        const { cseq } = request.headers;
        const head = [
          `${control ? "RTSP/1.0" : "HTTP/1.1"} ${status} ${status === 200 ? "OK" : "Error"}`,
          `Content-Length: ${body.length}`,
          ...(cseq ? [`CSeq: ${cseq}`] : []),
        ];
        const bytes = Buffer.concat([
          Buffer.from(`${head.join("\r\n")}\r\n\r\n`),
          body,
        ]);
        socket.write(control ? control.encrypt(bytes) : bytes);
      }
    };

    let control: HAPSession | undefined;
    let sealed: Buffer = Buffer.alloc(0);
    read(socket, async (bytes) => {
      if (control) {
        const { plaintext, rest } = control.decryptAvailable(
          Buffer.concat([sealed, bytes]),
        );
        sealed = rest;
        waiting = await requests(Buffer.concat([waiting, plaintext]), control);
        return;
      }
      waiting = await requests(Buffer.concat([waiting, bytes]));
      if (!secret || isSealed) return;
      isSealed = true;
      control = await this.#session(secret, "Control-Salt", [
        "Control-Read-Encryption-Key",
        "Control-Write-Encryption-Key",
      ]);
    });
  }

  async #session(secret: Buffer, salt: string, [out, into]: [string, string]) {
    return new HAPSession(
      await hkdfSha512(secret, salt, out, 32),
      await hkdfSha512(secret, salt, into, 32),
    );
  }

  /** Opens the channel a SETUP asks for: the box's events, or its player's. */
  async #channel(
    plist: Buffer,
    secret: Buffer,
    control: Socket,
    player: Player,
  ) {
    const asked = parsePlist(plist, 1024 * 1024) as Map<string, unknown>;
    const streams = asked.get("streams") as Map<string, number>[] | undefined;
    const kept = (socket: Socket) =>
      control.on("close", () => socket.destroy());
    if (!streams) {
      const session = await this.#session(secret, "Events-Salt", [
        "Events-Write-Encryption-Key",
        "Events-Read-Encryption-Key",
      ]);
      const port = await this.#serve((socket) => {
        kept(socket);
        read(
          socket,
          reader(session, () => Buffer.alloc(0)),
        );
        const asks =
          "POST /command RTSP/1.0\r\nCSeq: 7\r\nContent-Length: 0\r\n\r\n";
        socket.write(session.encrypt(Buffer.from(asks)));
      });
      return writePlist(new Map([["eventPort", port]]));
    }
    const session = await this.#session(
      secret,
      `DataStream-Salt${streams[0]!.get("seed")}`,
      ["DataStream-Input-Encryption-Key", "DataStream-Output-Encryption-Key"],
    );
    const port = await this.#serve((socket) => {
      kept(socket);
      this.#play(socket, session, player);
    });
    const stream = new Map([
      ["type", 130],
      ["dataPort", port],
    ]);
    return writePlist(new Map([["streams", [stream]]]));
  }

  /** The player's messages, MRP, both ways. */
  #play(socket: Socket, session: HAPSession, player: Player) {
    const send = (messages: ProtocolMessage[]) => {
      if (socket.destroyed || messages.length === 0) return;
      const encoded = messages.map((each) => MRPMessage.encode(each));
      socket.write(session.encrypt(buildDataStreamFrame(...encoded)));
    };
    player.on("change", () =>
      send([
        { ...this.#info(player), type: MessageType.DeviceInfoUpdate },
        ...this.#playing(player),
        ...this.#volume(player),
      ]),
    );
    player.on("close", (reason) => {
      if (reason !== "sleep") return;
      send([
        {
          type: MessageType.SetConnectionState,
          ".setConnectionStateMessage": { state: ConnectionState.Disconnected },
        },
      ]);
    });
    const answered = async (bytes: Buffer) => {
      const request = MRPMessage.decode(bytes);
      const { identifier } = request;
      const replies = await this.#answer(request, player);
      send(replies.map((reply) => ({ identifier, ...reply })));
    };
    read(
      socket,
      reader(session, (plain) => {
        for (;;) {
          const frame = parseDataStreamFrame(plain, 0);
          if (!frame) return plain;
          plain = plain.subarray(frame.totalSize);
          for (const bytes of frame.protobufMessages) void answered(bytes);
        }
      }),
    );
  }

  async #answer(
    request: ProtocolMessage,
    player: Player,
  ): Promise<ProtocolMessage[]> {
    switch (request.type) {
      case MessageType.DeviceInfo:
        return [this.#info(player)];
      case MessageType.GetVolumeControlCapabilities:
        return [
          {
            type: MessageType.GetVolumeControlCapabilitiesResult,
            ".getVolumeControlCapabilitiesResultMessage": {
              capabilities: {
                volumeControlAvailable: true,
                volumeCapabilities: player.volume === null ? 1 : 2,
              },
            },
          },
        ];
      case MessageType.GetVolume:
        return [
          {
            type: MessageType.GetVolumeResult,
            ".getVolumeResultMessage": { volume: (player.volume ?? 0) / 100 },
          },
        ];
      case MessageType.SetVolume: {
        const { volume = 0 } = request[".setVolumeMessage"] ?? {};
        await player.setVolume(Math.round(volume * 1000) / 10);
        return [];
      }
      case MessageType.PlaybackQueueRequest: {
        // Without a picture it asks for one of no size.
        const isAsked = !!request[".playbackQueueRequestMessage"]?.artworkWidth;
        const picture = isAsked ? await player.picture() : null;
        return this.#playing(player, picture?.data);
      }
      case MessageType.SendCommand: {
        const asked = request[".sendCommandMessage"];
        const [command] = Object.entries(commands).find(
          ([, id]) => id === asked?.command,
        ) as [PlayerCommand, Command];
        await (command === "seek"
          ? player.send(command, asked!.options!.playbackPosition!)
          : player.send(command));
        return [
          {
            type: MessageType.SendCommandResult,
            ".sendCommandResultMessage": { sendError: 0 },
          },
        ];
      }
      case MessageType.ModifyOutputContextRequest:
        await player.leaveGroup();
        return [{ type: 0 }];
      default:
        return [];
    }
  }

  #info(player: Player): ProtocolMessage {
    return {
      type: MessageType.DeviceInfo,
      ".deviceInfoMessage": said({
        uniqueIdentifier: this.box.deviceId,
        name: this.box.name,
        // How much is awake behind it: nothing while it sleeps.
        logicalDeviceCount: player.power === "on" ? 1 : 0,
        deviceUID: output,
        groupUID: player.group ?? undefined,
        isGroupLeader: false,
        isAirplayActive: player.group !== null,
      }),
    };
  }

  #volume(player: Player): ProtocolMessage[] {
    if (player.volume === null) return [];
    return [
      {
        type: MessageType.VolumeDidChange,
        ".volumeDidChangeMessage": {
          volume: player.volume / 100,
          outputDeviceUID: output,
        },
      },
    ];
  }

  /** What plays, and the commands that takes. */
  #playing(player: Player, artworkData?: Uint8Array): ProtocolMessage[] {
    const { playing } = player;
    const client = said({
      bundleIdentifier: playing.app?.id,
      displayName: playing.app?.name,
    });
    const takes = Object.entries(commands).map(([name, command]) => ({
      command,
      says: player.can(name as PlayerCommand),
    }));
    // It lists them all or none: one it isn't sure of, it says it takes.
    const isKnown = takes.some(({ says }) => says !== "unknown");
    const mediaType =
      playing.kind === undefined
        ? undefined
        : playing.kind === "video"
          ? MediaType.Video
          : MediaType.Audio;
    return [
      {
        type: MessageType.SetNowPlayingClient,
        ".setNowPlayingClientMessage": { client },
      },
      {
        type: MessageType.SetState,
        ".setStateMessage": said({
          playerPath: { client },
          playbackState: states[playing.state] ?? PlaybackState.Unknown,
          supportedCommands: isKnown
            ? {
                supportedCommands: takes.map(({ command, says }) => ({
                  command,
                  enabled: says !== "no",
                })),
              }
            : undefined,
          playbackQueue: {
            location: 0,
            contentItems: [
              said({
                identifier: "item",
                artworkData: artworkData && Buffer.from(artworkData),
                metadata: said({
                  title: playing.title,
                  trackArtistName: playing.artist,
                  albumName: playing.album,
                  seriesName: playing.series,
                  seasonNumber: playing.season,
                  episodeNumber: playing.episode,
                  contentIdentifier: playing.contentId,
                  mediaType,
                  mediaSubType:
                    playing.kind === "music" ? MediaSubType.Music : undefined,
                  duration: playing.duration,
                  elapsedTime: playing.position,
                  elapsedTimeTimestamp:
                    playing.positionAt === undefined
                      ? undefined
                      : (playing.positionAt - appleEpoch) / 1000,
                  playbackRate: playing.rate,
                  isAlwaysLive: playing.live,
                  artworkAvailable: playing.artwork,
                  artworkIdentifier: playing.artworkId,
                }),
              }),
            ],
          },
        }),
      },
    ];
  }
}
