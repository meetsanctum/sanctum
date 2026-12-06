import type {
  CapabilityInfo,
  DeviceInfo,
  DeviceType,
  Language,
  MediaPlayback,
} from "@meetsanctum/app-sdk";
import type { Tile } from "@meetsanctum/ui-sdk";

import { mediaWords } from "./media-words";

// What media players say, in words: on a player's tile, in its detail and
// in Media's summary. A player says what is playing by its title, or by the
// app playing it where it gives no title. Its words are media-words.*.ts'.

export type Media = Extract<CapabilityInfo, { kind: "media" }>;
type MediaState = NonNullable<Media["state"]>;

export const isMedia = (capability: CapabilityInfo): capability is Media =>
  capability.kind === "media";

/** What is playing, as a tile names it: its title, or the app's name. */
function whatsPlaying(state: MediaState): string | null {
  return state.media?.title ?? state.app?.name ?? null;
}

/** What a media player's tile shows, and what it tells a screen reader. */
export type MediaTileText = {
  text: string;
  /** Whether the text names what plays, which scrolls where it's too long. */
  scrollStatus?: boolean;
  /** What it is doing, which a screen reader hears as its description. */
  playbackDescription?: string;
};

/**
 * What a media player's tile says under its name: what plays, by title or
 * app ("Slow Horses"), while it plays or is paused, which the picture in
 * place of its round shows, and "Not responding" when it missed the last
 * command. Otherwise it says nothing: the round shows what the device is,
 * and a screen reader hears what it is doing ("Off", "Loading · Slow
 * Horses", "On · Netflix") as its description.
 */
export function mediaTileText(
  language: Language,
  capability: Media,
): MediaTileText {
  const words = mediaWords[language];
  const { state } = capability;
  if (capability.sync === "conflict") return { text: words.notResponding };
  if (!state) return { text: "" };
  if (state.on === false) return { text: "", playbackDescription: words.off };
  const what = whatsPlaying(state);
  switch (state.activity) {
    case "playing":
    case "paused":
      return what
        ? {
            text: what,
            scrollStatus: true,
            playbackDescription: words[state.activity],
          }
        : { text: "", playbackDescription: words[state.activity] };
    case "loading":
      return {
        text: "",
        playbackDescription: what ? words.loadingWhat(what) : words.loading,
      };
  }
  return state.app
    ? { text: "", playbackDescription: words.onWith(state.app.name) }
    : { text: "" };
}

/**
 * Whether a player's tile shows the picture of what plays in place of its
 * round: while it plays or is paused.
 */
export function showsPicture({ state }: Media): boolean {
  return (
    state?.on !== false &&
    (state?.activity === "playing" || state?.activity === "paused")
  );
}

/**
 * What a media player's detail, which shows what plays, says of it: only
 * what it is doing, "Playing", "Paused", "Loading", "On · Netflix" while
 * an app is open with nothing playing, "Off" or "Not playing"; "Not
 * responding" when it missed the last command.
 */
export function mediaText(language: Language, capability: Media): string {
  const words = mediaWords[language];
  const { state } = capability;
  if (capability.sync === "conflict") return words.notResponding;
  if (!state) return words.notPlaying;
  if (state.on === false) return words.off;
  switch (state.activity) {
    case "playing":
      return words.playing;
    case "paused":
      return words.paused;
    case "loading":
      return words.loading;
  }
  return state.app ? words.onWith(state.app.name) : words.notPlaying;
}

export function isPlaying({ state }: Media): boolean {
  return state?.on !== false && state?.activity === "playing";
}

/**
 * Whether the player takes a step of playback now: where it can, and where
 * the app playing takes it, if the player says which it does (`takes`).
 */
export function takesNow(capability: Media, playback: MediaPlayback): boolean {
  const { state, observed, sync, features } = capability;
  // While play or pause awaits confirmation, the command list still
  // describes the reported activity. Let the opposite press through.
  const reversesPending =
    sync === "pending" &&
    state?.activity !== observed?.activity &&
    ((playback === "play" && state?.activity === "paused") ||
      (playback === "pause" && state?.activity === "playing"));
  return (
    features.playback.includes(playback) &&
    (reversesPending || (state?.takes?.includes(playback) ?? true))
  );
}

/**
 * Whether a step the player can do is one the app playing doesn't take
 * now, so its button is dimmed for that reason.
 */
export function refusedNow(capability: Media, playback: MediaPlayback) {
  return (
    capability.features.playback.includes(playback) &&
    !takesNow(capability, playback)
  );
}

function activeGroup({ availability }: DeviceInfo, { state }: Media) {
  if (
    availability === "offline" ||
    state?.activity === "idle" ||
    state?.on === false
  )
    return undefined;
  return state?.group;
}

/**
 * The players that share a stream with `player` on `device`, itself
 * included: its driver's available players reporting the same group while
 * neither off nor idle, as each device and its player.
 */
export function playersTogether(
  devices: readonly DeviceInfo[],
  device: DeviceInfo,
  player: Media,
): { device: DeviceInfo; capability: Media }[] {
  const group = activeGroup(device, player);
  if (group === undefined) return [];
  return devices.flatMap((each) =>
    each.driver !== device.driver
      ? []
      : each.capabilities
          .filter(isMedia)
          .flatMap((capability) =>
            activeGroup(each, capability) === group
              ? [{ device: each, capability }]
              : [],
          ),
  );
}

/**
 * Whether a player's round button can play or pause it now: it pauses what
 * plays and plays what is paused, where the player and the app playing take
 * that, and does nothing while it is off or has nothing to play.
 */
export function canPlayPause(capability: Media): boolean {
  const { state } = capability;
  if (!state || state.on === false) return false;
  if (state.activity === "playing") return takesNow(capability, "pause");
  if (state.activity === "paused") return takesNow(capability, "play");
  return false;
}

// The types a media player is shown as, in the order Media's summary lists
// them.
const summaryTypes = [
  "tv",
  "speaker",
  "smart-speaker",
  "media-player",
] as const satisfies readonly DeviceType[];

/**
 * Media's summary: for each type the home's players are shown as, how many
 * are playing, or "Not playing" while none is.
 */
export function mediaSummary(
  language: Language,
  tiles: readonly Tile[],
  devices: readonly DeviceInfo[],
): { type: DeviceType; title: string; status: string }[] {
  const words = mediaWords[language];
  const typeOf = new Map(devices.map((device) => [device.id, device.type]));
  const mediaTypes = new Set<DeviceType>(summaryTypes);
  const counts = new Map<DeviceType, { playing: number }>();
  for (const tile of tiles) {
    if (tile.kind !== "media") continue;
    const deviceType = typeOf.get(tile.deviceId);
    const type =
      deviceType && mediaTypes.has(deviceType) ? deviceType : "media-player";
    const count = counts.get(type) ?? { playing: 0 };
    if (tile.media?.playing) count.playing += 1;
    counts.set(type, count);
  }
  return summaryTypes.flatMap((type) => {
    const count = counts.get(type);
    if (!count) return [];
    const { playing } = count;
    const status = playing > 0 ? words.countPlaying(playing) : words.notPlaying;
    return [{ type, title: words.types[type], status }];
  });
}
