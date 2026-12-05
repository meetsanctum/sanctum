import type { NotificationBarPlaying } from "@meetsanctum/app-sdk";
import type { Tile } from "@meetsanctum/ui-sdk";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { useArtwork } from "./artwork";
import { isMedia } from "./media";
import { missingArtwork } from "./media-detail";
import type { BarPage } from "./notification-bar-items";
import type { en } from "./notification-bar-words.en";
import type { Devices } from "./use-devices";

type Player = { device: string; capability: string };

// Something playing on the notification bar: its picture, with bars moving
// over it while it plays, what plays and where, its room by name or from
// two rooms on a count, and from two players on how many play it. Pressing
// it opens its player's page, or with several players the bar's list,
// which has a row for each of them.

export type PlayingView = {
  kind: "playing";
  id: string;
  title: string;
  where: string | null;
  /** How many play it, from two on: "2 speakers". */
  count: string | null;
  artwork: string | undefined;
  isPlaying: boolean;
  /** The player whose page it opens. */
  opens: Player | undefined;
  /**
   * From two on, each player that plays it by its name, the one that
   * started first and the rest by name: the list's rows.
   */
  players: readonly { opens: Player; name: string }[];
};

export function playingView(
  item: NotificationBarPlaying,
  home: {
    devices: Devices["devices"];
    tiles: readonly Tile[];
    rooms: readonly { id: string; name: string }[];
    language: string;
  },
  page: BarPage,
  words: typeof en,
): PlayingView {
  const { devices } = home;
  // On a room's page, that room's player; elsewhere the one that started.
  const roomId = page.kind === "room" ? page.id : undefined;
  const player =
    item.players.find(
      ({ device }) =>
        roomId !== undefined &&
        devices.find((each) => each.id === device)?.roomId === roomId,
    ) ?? item.players[0];
  const starter = item.players[0];
  const capability = devices
    .find((each) => each.id === starter?.device)
    ?.capabilities.find((each) => each.id === starter?.capability);
  const state =
    capability && isMedia(capability) ? capability.state : undefined;
  const [onlyRoom] = item.rooms;
  const deviceOf = (id: string) => devices.find((each) => each.id === id);
  const named = item.players.flatMap((each) => {
    const tile = home.tiles.find(
      (one) =>
        one.kind === "media" &&
        one.deviceId === each.device &&
        one.capabilityId === each.capability,
    );
    return tile ? [{ opens: each, name: tile.name }] : [];
  });
  const [first, ...others] = named;
  others.sort((a, b) => a.name.localeCompare(b.name, home.language));
  const players = first && others.length > 0 ? [first, ...others] : [];
  const speakers = item.players.every(({ device }) => {
    const type = deviceOf(device)?.type;
    return type === "speaker" || type === "smart-speaker";
  });
  return {
    kind: "playing",
    id: item.id,
    title: state?.media?.title ?? state?.app?.name ?? words.somethingPlaying,
    where:
      item.rooms.length > 1
        ? words.rooms(item.rooms.length)
        : onlyRoom !== undefined
          ? (home.rooms.find((room) => room.id === onlyRoom)?.name ?? null)
          : null,
    count:
      item.players.length > 1
        ? speakers
          ? words.speakers(item.players.length)
          : words.players(item.players.length)
        : null,
    artwork: state?.media?.artwork,
    isPlaying: item.playing,
    opens: player,
    players,
  };
}

/**
 * The list's rows for what is on the bar: an item that several players
 * play gives a row to each of them, named by the player, which opens its
 * page.
 */
export function rowsOf<View extends { kind: string }>(
  views: readonly View[],
): (View | PlayingView)[] {
  return views.flatMap((view) => {
    if (!isPlayingView(view) || view.players.length === 0) return [view];
    return view.players.map((player) => ({
      ...view,
      id: `${view.id}/${player.opens.device}/${player.opens.capability}`,
      where: player.name,
      count: null,
      opens: player.opens,
      players: [],
    }));
  });
}

const isPlayingView = (view: { kind: string }): view is PlayingView =>
  view.kind === "playing";

/** What a screen reader hears of it: "Midnight City, Kitchen, Playing". */
export const playingLabel = (view: PlayingView, words: typeof en) =>
  words.item(
    view.title,
    [view.where, view.count].filter(Boolean).join(", ") || null,
    view.isPlaying ? words.playing : words.paused,
  );

/**
 * On the bar, the picture over what plays and where; in the list's row,
 * both on one line, where in the muted colour, and a › at the row's end.
 */
export function PlayingContent(props: {
  view: PlayingView;
  layout: "bar" | "row";
}) {
  const { view } = props;
  if (props.layout === "row") {
    return (
      <>
        <PlayingPicture view={view} />
        <span className="flex min-w-0 grow items-baseline gap-2">
          <span className="truncate">{view.title}</span>
          {view.where && (
            <span className="shrink-0 text-[var(--graphite-on-carbon)]">
              {view.where}
            </span>
          )}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-[18px] shrink-0 opacity-60"
        />
      </>
    );
  }
  return (
    <>
      <PlayingPicture view={view} />
      <span className="flex min-w-0 flex-col text-left">
        <span className="truncate text-sm leading-5">{view.title}</span>
        {(view.where || view.count) && (
          <span className="truncate text-xs leading-4 text-[var(--graphite-on-carbon)]">
            {[view.where, view.count].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
    </>
  );
}

// The picture of what plays, 32 px with small corners, and the playing
// bars over it on a wash while it plays.
export function PlayingPicture(props: { view: PlayingView }) {
  const artwork = useArtwork(props.view.artwork);
  const url = artwork && artwork !== "missing" ? artwork.url : null;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="relative size-8 shrink-0 overflow-hidden rounded-md">
      {url && url !== failed ? (
        <img
          src={url}
          alt=""
          onError={() => setFailed(url)}
          className="size-full object-cover"
        />
      ) : (
        <span
          className="block size-full"
          style={{ background: missingArtwork }}
        />
      )}
      {props.view.isPlaying && (
        <span aria-hidden="true" className="playing-bars">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}
