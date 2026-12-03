import { EventEmitter } from "node:events";

import { maxBlobBytes } from "@meetsanctum/app-sdk";
import * as appleHome from "@meetsanctum/apple-home-connect";
import {
  AppleTV,
  Credentials,
  MediaSubType,
  MediaType,
  PlaybackState,
  PowerState,
  type FeatureAvailability,
  type Message,
  type NowPlayingInfo,
} from "node-appletv-remote";

import { nowPlayingDataOf, type NowPlayingData } from "./now-playing-data.js";
import { episodeOf, seasonOf } from "./playing.js";

// The one module that speaks to Apple TVs and HomePods: pairing an Apple TV
// with a code on its screen, over AirPlay and over Companion, a Companion
// connection for its power and volume, and a player connection, MRP over
// AirPlay, for what plays. Apple TVs go through @meetsanctum/apple-home-connect.
// A HomePod has no screen and pairs afresh without a code on every player
// connection, which is all it has; its player goes through node-appletv-remote,
// whose errors are plain messages. Both libraries' errors become errors of
// this module's own, so the rest of the app and its tests never see either.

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

// A HomePod refusing its pairing without a code, as the Home app's speaker
// access decides: /pair-pin-start refused, or an error in its M2 or M4.
const refusedMessage =
  /^HTTP (401|403|470) |^Transient pair-setup M[24] error: 2$/;
const unreachableCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ETIMEDOUT",
  "EPIPE",
]);

/** An error from either library as one of ours, where it is one we know. */
export function errorOf(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const ours = fromAppleHome(error);
  if (ours) return ours;
  // The rest of apple-home-connect's errors say what they are already.
  if (error instanceof appleHome.AppleHomeError) return error;
  const { message } = error;
  if (refusedMessage.test(message)) return new NotAllowed(message);
  const code = (error as NodeJS.ErrnoException).code;
  if (
    (code !== undefined && unreachableCodes.has(code)) ||
    /timed? ?out/i.test(message)
  ) {
    return new Unreachable(message);
  }
  return error;
}

// apple-home-connect's errors are typed; Refused, ProtocolError and Closed
// stay as they are, with their messages, for the activity log.
function fromAppleHome(error: Error): Error | null {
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
  return null;
}

async function translated<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw errorOf(error);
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
 * An Apple TV's Companion connection, through apple-home-connect. It says it
 * closed once, whichever side closed it, as the HomePod's player does.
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

/** An Apple TV's player, through apple-home-connect, closing as the link does. */
class TvPlayer extends EventEmitter implements Player {
  // An Apple TV's volume goes in steps, on its Companion connection.
  readonly volume = null;
  private closed = false;

  constructor(private readonly player: appleHome.Player) {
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

  can(command: PlayerCommand) {
    return this.player.can(command);
  }

  send(...request: PlayerRequest) {
    return translated(() => this.player.send(...request));
  }

  setVolume(): Promise<void> {
    return Promise.reject(
      new Error("An Apple TV's volume changes in steps, over Companion"),
    );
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

const powerOf = (state: PowerState): BoxPower =>
  state === PowerState.On ? "on" : state === PowerState.Off ? "off" : "unknown";

// MRP's timestamps count seconds from 2001, Apple's epoch.
const appleEpochMs = Date.UTC(2001, 0, 1);

const stateOf = (state: PlaybackState): PlayerState =>
  state === PlaybackState.Playing
    ? "playing"
    : state === PlaybackState.Paused || state === PlaybackState.Interrupted
      ? "paused"
      : state === PlaybackState.Stopped
        ? "stopped"
        : state === PlaybackState.Seeking
          ? "seeking"
          : "unknown";

function kindOf(info: NowPlayingInfo): Playing["kind"] {
  if (info.mediaType === MediaType.Video) return "video";
  if (info.mediaType !== MediaType.Audio) return undefined;
  return info.mediaSubType === MediaSubType.Music ? "music" : "audio";
}

const finite = (value: number) => (Number.isFinite(value) ? value : undefined);

// MRP's volume, from 0 to 100, where the player says one.
const levelOf = (level: number | undefined) =>
  level !== undefined && Number.isFinite(level)
    ? Math.min(100, Math.max(0, level))
    : null;

// The library keeps one copy of an item's packed info until the item
// changes, so each copy is read once.
const packed = new WeakMap<Uint8Array, NowPlayingData>();

function packedOf(info: NowPlayingInfo): NowPlayingData {
  const data = info.nowPlayingInfoData;
  if (!data) return {};
  let read = packed.get(data);
  if (!read) packed.set(data, (read = nowPlayingDataOf(data)));
  return read;
}

export function playingOf(info: NowPlayingInfo): Playing {
  // The TV app reports Playing at rate 0 after a seek. Other apps can
  // report the same combination when paused, so use the library's state.
  const state = stateOf(
    info.appBundleIdentifier === "com.apple.TVWatchList"
      ? info.reportedPlaybackState
      : info.playbackState,
  );
  // The TV app leaves MRP's season and episode empty, and packs them.
  const extra = packedOf(info);
  const at =
    info.hasElapsedTime && info.timestamp > 0
      ? appleEpochMs + info.timestamp * 1000
      : undefined;
  return {
    state,
    app: info.appBundleIdentifier
      ? {
          id: info.appBundleIdentifier,
          name: info.appDisplayName || info.appBundleIdentifier,
        }
      : null,
    title: info.title.trim() ? info.title : (extra.episodeTitle ?? ""),
    artist: info.artist,
    album: info.album,
    series: info.seriesName,
    season: seasonOf(info.seasonNumber) ?? seasonOf(extra.season),
    episode: episodeOf(info.episodeNumber) ?? episodeOf(extra.episode),
    contentId: info.contentIdentifier,
    uniqueId: info.uniqueIdentifier,
    kind: kindOf(info),
    duration: info.hasDuration ? finite(info.duration) : undefined,
    position: info.hasElapsedTime ? finite(info.elapsedTime) : undefined,
    positionAt: at !== undefined && Number.isFinite(at) ? at : undefined,
    live: info.isAlwaysLive,
    artwork: info.artworkAvailable,
    artworkId: info.artworkIdentifier,
  };
}

const nothingPlaying: Playing = {
  state: "unknown",
  app: null,
  title: "",
  artist: "",
  album: "",
  series: "",
};

// MRP's SetConnectionState: 3 is the box ending the session as it sleeps.
const setConnectionState = 38;
const disconnected = 3;

/** A picture's type from its first bytes, or null where it's none we send. */
export function pictureTypeOf(data: Uint8Array): Picture["type"] | null {
  if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
  if (
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return "image/png";
  }
  const ascii = (at: number) =>
    String.fromCharCode(...data.subarray(at, at + 4));
  if (ascii(0) === "RIFF" && ascii(8) === "WEBP") return "image/webp";
  return null;
}

const features = {
  play: "play",
  pause: "pause",
  stop: "stop",
  next: "next",
  previous: "previous",
  seek: "setPosition",
} as const;

/** A HomePod's player, through node-appletv-remote. */
class MrpPlayer extends EventEmitter implements Player {
  power: BoxPower = "unknown";
  playing: Playing = nothingPlaying;
  volume: number | null = null;
  private closed: PlayerClose | null = null;

  constructor(private readonly tv: AppleTV) {
    super();
    const changed = () => {
      if (!this.closed) this.emit("change");
    };
    tv.on("powerState", (state: PowerState) => {
      this.power = powerOf(state);
      changed();
    });
    tv.on("message", (message: Message) => {
      if (message.type !== setConnectionState) return;
      const payload = message.payload as {
        ".setConnectionStateMessage"?: { state?: number };
      };
      if (payload[".setConnectionStateMessage"]?.state === disconnected) {
        this.end("sleep");
      }
    });
    tv.on("nowPlaying", (info: NowPlayingInfo) => {
      this.playing = playingOf(info);
      changed();
    });
    tv.on("volume", (level: number | undefined) => {
      this.volume = levelOf(level);
      changed();
    });
    tv.on("featureAvailability", changed);
    tv.on("close", () => this.end());
  }

  async start() {
    this.playing = playingOf(await this.tv.getNowPlaying());
    this.volume = levelOf(this.tv.volume);
    if (this.closed) throw new Unreachable("The player closed during setup");
  }

  get sleeping() {
    return this.closed === "sleep";
  }

  get isClosed() {
    return this.closed !== null;
  }

  can(command: PlayerCommand) {
    const said: FeatureAvailability = this.tv.featureAvailability(
      features[command],
    );
    return said === "supported" ? "yes" : said === "unknown" ? "unknown" : "no";
  }

  send(...[command, position]: PlayerRequest) {
    return translated(() => {
      switch (command) {
        case "play":
          return this.tv.play();
        case "pause":
          return this.tv.pause();
        case "stop":
          return this.tv.stop();
        case "next":
          return this.tv.next();
        case "previous":
          return this.tv.previous();
        case "seek":
          return this.tv.setPosition(position);
      }
    });
  }

  setVolume(level: number) {
    return translated(() => this.tv.setVolume(level));
  }

  picture() {
    return translated(async () => {
      const bytes = await this.tv.requestArtwork(600, 600);
      if (!bytes || bytes.byteLength > maxBlobBytes) return null;
      const data = new Uint8Array(bytes);
      const type = pictureTypeOf(data);
      return type ? { type, data } : null;
    });
  }

  private end(reason: PlayerClose = "closed") {
    if (this.closed) return;
    this.closed = reason;
    this.emit("close", reason);
    void this.tv.close();
  }

  close() {
    this.end();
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
        if (keys) {
          const player = await appleHome.connectPlayer(
            { address: box.address, port: box.airplayPort },
            keysFor(keys, "airplay"),
            { name: pairingName },
          );
          return new TvPlayer(player);
        }
        return playHomePod(box);
      }),
  };
}

// A HomePod's player, through node-appletv-remote with a pairing of its own
// that needs no code.
async function playHomePod(box: PlayerEndpoint): Promise<Player> {
  const tv = new AppleTV({
    name: box.name,
    deviceId: box.deviceId,
    model: box.model,
    address: box.address,
    port: box.airplayPort,
  });
  const player = new MrpPlayer(tv);
  try {
    // MRP over AirPlay, all a HomePod has.
    await tv.connect(Credentials.transient());
    await player.start();
  } catch (error) {
    void tv.close();
    if (player.sleeping) {
      throw new PlayerSleeping("The HomePod slept during player setup");
    }
    throw error;
  }
  return player;
}
