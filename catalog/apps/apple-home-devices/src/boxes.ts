import { EventEmitter } from "node:events";

import { maxBlobBytes } from "@meetsanctum/app-sdk";
import * as appleHome from "@meetsanctum/apple-home-connect";

// The one module that speaks to Apple TVs and HomePods, through
// @meetsanctum/apple-home-connect: pairing an Apple TV with a code on its
// screen, over AirPlay and over Companion, a Companion connection for its
// power and volume, and a player connection, MRP over AirPlay, for what
// plays. A HomePod has no screen and pairs afresh without a code on every
// player connection, which is all it has. The library's errors become this
// module's own, so the rest of the app and its tests never see them.

/** Where one box is reached, from what it announces. */
export type Endpoint = {
  /** Its AirPlay device id, its MAC address in capitals. */
  deviceId: string;
  /** Its name in tvOS. */
  name: string;
  /** Its model, as AirPlay announces it: "AppleTV14,1". */
  model: string;
  address: string;
  airplayPort: number;
  companionAddress: string;
  companionPort: number;
};

/** Where a box's player is reached: AirPlay, all a HomePod has. */
export type PlayerEndpoint = Pick<
  Endpoint,
  "deviceId" | "name" | "model" | "address" | "airplayPort"
>;

/** What a pairing leaves for later connections: long-term keys, in hex. */
export type Keys = {
  clientId: string;
  clientLTSK: string;
  clientLTPK: string;
  serverLTPK: string;
  serverId: string;
};

/** A pairing whose code is on the box's screen. */
export interface Pairing {
  /** Finishes it with the code, which closes it either way. */
  finish(code: string): Promise<Keys>;
  close(): void;
}

/** Whether the box says it's on, and whether it takes volume up and down. */
export type BoxPower = "on" | "off" | "unknown";
export type BoxVolume = "available" | "unavailable" | "unknown";

/** A connection to one box, for its power and volume. */
export interface Link {
  readonly power: BoxPower;
  readonly volume: BoxVolume;
  /**
   * Its media controls, as flags, or null before it says: they change as
   * something starts, pauses or stops playing, and stay for a paused item
   * while the box sleeps.
   */
  readonly controls: number | null;
  /** Something it says changed: its power, its volume or its controls. */
  on(event: "change", listener: () => void): this;
  /** Either side closed the connection. */
  on(event: "close", listener: () => void): this;
  wake(): Promise<void>;
  sleep(): Promise<void>;
  volumeUp(): Promise<void>;
  volumeDown(): Promise<void>;
  close(): void;
}

/** What the box says of its player's state, as it reports it. */
export type PlayerState =
  "playing" | "paused" | "stopped" | "seeking" | "unknown";

/** What the box says is playing, its words empty where it says none. */
export type Playing = {
  state: PlayerState;
  /** The app that plays: its bundle id and its name. */
  app: { id: string; name: string } | null;
  title: string;
  artist: string;
  album: string;
  series: string;
  season?: number;
  episode?: number;
  contentId?: string;
  uniqueId?: string;
  kind?: "music" | "audio" | "video";
  duration?: number;
  /** Where it was, in seconds, at `positionAt`, in ms since 1970. */
  position?: number;
  positionAt?: number;
  /**
   * Whether it's a live stream, such as a radio station, whose position
   * counts the stream across its songs rather than the item.
   */
  live?: boolean;
  /** Whether it says the item has a picture, and the picture's id. */
  artwork?: boolean;
  artworkId?: string;
};

export type PlayerRequest =
  | [command: "play" | "pause" | "stop" | "next" | "previous"]
  | [command: "seek", position: number];

export type PlayerCommand = PlayerRequest[0];
export type PlayerClose = "closed" | "sleep";

export type Picture = {
  type: "image/jpeg" | "image/png" | "image/webp";
  data: Uint8Array;
};

/** A connection to one box's player: what plays, and playback. */
export interface Player {
  readonly isClosed: boolean;
  /** Whether it's on, as the box tells each session. */
  readonly power: BoxPower;
  readonly playing: Playing;
  /** Its volume from 0 to 100, where it says one, as a HomePod does. */
  readonly volume: number | null;
  /** Something it says changed. */
  on(event: "change", listener: () => void): this;
  /** Either side closed it, or the box ended it on going to sleep. */
  on(event: "close", listener: (reason: PlayerClose) => void): this;
  /** Whether the app that plays takes the command now, where it says. */
  can(command: PlayerCommand): "yes" | "no" | "unknown";
  send(...request: PlayerRequest): Promise<void>;
  /** Sets its volume, from 0 to 100. */
  setVolume(level: number): Promise<void>;
  /** The playing item's picture, about 600 px wide, or null. */
  picture(): Promise<Picture | null>;
  close(): void;
}

/** What pairs with and connects to boxes; tests stand a fake box in for it. */
export interface Boxes {
  /** Asks the box to show AirPlay's code, and holds the pairing open. */
  pairAirPlay(box: Endpoint): Promise<Pairing>;
  /** Asks the box to show Companion's code, naming Sanctum on it. */
  pairCompanion(box: Endpoint): Promise<Pairing>;
  connect(box: Endpoint, keys: Keys): Promise<Link>;
  /**
   * Opens the player with AirPlay's keys, or, for a HomePod (null), with a
   * pairing of its own that needs no code.
   */
  play(box: PlayerEndpoint, keys: Keys | null): Promise<Player>;
}

/** The code didn't match what the box showed. */
export class WrongCode extends Error {
  override name = "WrongCode";
}

/** The box took the code away before it was entered. */
export class CodeExpired extends Error {
  override name = "CodeExpired";
}

/**
 * The box refused to pair at all, as its AirPlay access settings decide, or
 * a HomePod to connect, as the Home app's speaker access does.
 */
export class NotAllowed extends Error {
  override name = "NotAllowed";
}

/** The box couldn't be reached. */
export class Unreachable extends Error {
  override name = "Unreachable";
}

/** The box no longer knows Sanctum's keys. */
export class PairingLost extends Error {
  override name = "PairingLost";
}

/** The box signalled sleep while the player was opening. */
export class PlayerSleeping extends Error {
  override name = "PlayerSleeping";
}

// What the box calls itself on the pairings it lists.
const pairingName = "Sanctum";

/**
 * The library's errors the app acts on, as its own; Refused, ProtocolError
 * and Closed stay as they are, with their messages, for the activity log.
 */
function ours(error: unknown): unknown {
  if (!(error instanceof appleHome.AppleHomeError)) return error;
  const options = { cause: error };
  if (error instanceof appleHome.WrongCode)
    return new WrongCode(error.message, options);
  if (error instanceof appleHome.CodeExpired)
    return new CodeExpired(error.message, options);
  if (error instanceof appleHome.NotAllowed)
    return new NotAllowed(error.message, options);
  if (error instanceof appleHome.PairingLost)
    return new PairingLost(error.message, options);
  if (error instanceof appleHome.Unreachable)
    return new Unreachable(error.message, options);
  if (error instanceof appleHome.Sleeping)
    return new PlayerSleeping(error.message, options);
  return error;
}

async function translated<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw ours(error);
  }
}

// The keys the app keeps, from before apple-home-connect tagged each with
// its service, and back.
const keysFor = <Service extends appleHome.PairingService>(
  keys: Keys,
  service: Service,
): appleHome.Keys<Service> => ({ ...keys, service });

const keysOf = (keys: appleHome.Keys): Keys => ({
  clientId: keys.clientId,
  clientLTSK: keys.clientLTSK,
  clientLTPK: keys.clientLTPK,
  serverLTPK: keys.serverLTPK,
  serverId: keys.serverId,
});

function pairing(open: Promise<appleHome.Pairing>): Promise<Pairing> {
  return translated(async () => {
    const setup = await open;
    return {
      finish: (code) =>
        translated(async () => keysOf(await setup.finish(code))),
      close: () => setup.close(),
    };
  });
}

/**
 * An Apple TV's Companion connection. It says it closed once, whichever side
 * closed it, as a player does.
 */
class TvLink extends EventEmitter implements Link {
  private closed = false;

  constructor(private readonly link: appleHome.Link) {
    super();
    link.on("change", () => this.emit("change"));
    link.on("close", () => this.end());
  }

  get power() {
    return this.link.power;
  }

  get volume() {
    return this.link.volume;
  }

  get controls() {
    return this.link.controls;
  }

  wake = () => translated(() => this.link.wake());
  sleep = () => translated(() => this.link.sleep());
  volumeUp = () => translated(() => this.link.volumeUp());
  volumeDown = () => translated(() => this.link.volumeDown());

  private end() {
    if (this.closed) return;
    this.closed = true;
    this.emit("close");
  }

  close() {
    if (this.closed) return;
    try {
      this.link.close();
    } finally {
      this.end();
    }
  }
}

/**
 * A picture we send, or null where it's too big to keep. The library's bytes
 * are a view into the whole reply, so a kept picture gets its own copy.
 */
function pictureOf(picture: appleHome.Picture | null): Picture | null {
  if (!picture || picture.data.byteLength > maxBlobBytes) return null;
  return { type: picture.type, data: new Uint8Array(picture.data) };
}

/**
 * A box's player. A HomePod's says its volume level and takes a new one. An
 * Apple TV's volume goes in steps, on its Companion connection.
 */
class BoxPlayer extends EventEmitter implements Player {
  private closed = false;

  constructor(
    private readonly player: appleHome.Player,
    private readonly levels: boolean,
  ) {
    super();
    player.on("change", () => this.emit("change"));
    player.on("close", (reason) => this.end(reason));
  }

  get isClosed() {
    return this.closed;
  }

  get power() {
    return this.player.power;
  }

  get playing(): Playing {
    const { rate: _rate, ...playing } = this.player.playing;
    return playing;
  }

  get volume() {
    return this.levels ? this.player.volume : null;
  }

  can(command: PlayerCommand) {
    return this.player.can(command);
  }

  send(...request: PlayerRequest) {
    return translated(() => this.player.send(...request));
  }

  setVolume(level: number): Promise<void> {
    if (!this.levels) {
      return Promise.reject(
        new Error("An Apple TV's volume changes in steps, over Companion"),
      );
    }
    return translated(() => this.player.setVolume(level));
  }

  picture() {
    return translated(async () => pictureOf(await this.player.picture(600)));
  }

  private end(reason: PlayerClose) {
    if (this.closed) return;
    this.closed = true;
    this.emit("close", reason);
  }

  close() {
    if (this.closed) return;
    try {
      this.player.close();
    } finally {
      this.end("closed");
    }
  }
}

/** Boxes on the home's network. */
export function createBoxes(): Boxes {
  return {
    pairAirPlay: (box) =>
      pairing(
        appleHome.pairAirPlay({ address: box.address, port: box.airplayPort }),
      ),

    pairCompanion: (box) =>
      pairing(
        appleHome.pairCompanion(
          { address: box.companionAddress, port: box.companionPort },
          { name: pairingName },
        ),
      ),

    connect: (box, keys) =>
      translated(async () => {
        const link = await appleHome.connectCompanion(
          {
            address: box.companionAddress,
            port: box.companionPort,
            name: box.name,
            model: box.model,
          },
          keysFor(keys, "companion"),
        );
        return new TvLink(link);
      }),

    play: (box, keys) =>
      translated(async () => {
        const airplay = { address: box.address, port: box.airplayPort };
        // A HomePod pairs afresh without a code, under the same name.
        const player = keys
          ? await appleHome.connectPlayer(airplay, keysFor(keys, "airplay"), {
              name: pairingName,
            })
          : await appleHome.connectHomePod(airplay, { name: pairingName });
        return new BoxPlayer(player, keys === null);
      }),
  };
}
