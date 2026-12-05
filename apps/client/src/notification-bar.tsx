import type {
  NotificationBarItem,
  NotificationBarPlaying,
} from "@meetsanctum/app-sdk";
import { usePhone, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { useArtwork } from "./artwork";
import { useHomeDevices } from "./home-devices";
import { isMedia } from "./media";
import { missingArtwork } from "./media-detail";
import { isShownOn, type BarPage } from "./notification-bar-items";
import { notificationBarWords } from "./notification-bar-words";

// The notification bar: a tab that rises out of the window's frame at the
// bottom of the page when something is under way, and sinks back when
// nothing is left (notification-bar.css). It shows the front item that
// belongs to the page, and pressing it only ever opens a page. Something
// playing shows its picture, with bars moving over it while it plays,
// what plays and where: its room by name, or from two rooms on a count.
// Every veil covers it, as it covers the page.

/** Whether the bar has something to show on a page. */
export function hasBarItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): boolean {
  return frontItem(items, page) !== undefined;
}

// Only something playing has a look yet.
function frontItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): NotificationBarPlaying | undefined {
  return items.find(
    (item): item is NotificationBarPlaying =>
      item.kind === "playing" && isShownOn(item, page),
  );
}

type View = {
  id: string;
  title: string;
  where: string | null;
  artwork: string | undefined;
  isPlaying: boolean;
  /** The player whose page it opens. */
  opens: { device: string; capability: string } | undefined;
};

// How long the tab takes to sink, which keeps what it showed meanwhile.
const sinkMs = 300;

export function NotificationBar(props: {
  items: readonly NotificationBarItem[];
  page: BarPage;
  isVeiled: boolean;
  /** Opens a player's page. */
  open: (tile: Tile) => void;
}) {
  const { language, words } = useWords(notificationBarWords);
  const { devices, tiles, places } = useHomeDevices();
  // On a phone it floats as frosted glass; elsewhere it is solid.
  const isPhone = usePhone();
  const item = frontItem(props.items, props.page);

  let view: View | undefined;
  if (item) {
    // On a room's page, that room's player; elsewhere the one that started.
    const roomId = props.page.kind === "room" ? props.page.id : undefined;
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
    view = {
      id: item.id,
      title: state?.media?.title ?? state?.app?.name ?? words.somethingPlaying,
      where:
        item.rooms.length > 1
          ? words.rooms(item.rooms.length)
          : onlyRoom !== undefined
            ? (places?.rooms.find((room) => room.id === onlyRoom)?.name ?? null)
            : null,
      artwork: state?.media?.artwork,
      isPlaying: item.playing,
      opens: player,
    };
  }

  // What it showed stays while it sinks. The view is built afresh each
  // draw, so what it shows is what counts.
  const [kept, setKept] = useState<View | undefined>(view);
  const viewKey = view && JSON.stringify(view);
  useEffect(() => {
    if (view) {
      setKept(view);
      return;
    }
    const gone = setTimeout(() => setKept(undefined), sinkMs);
    return () => clearTimeout(gone);
  }, [viewKey]);
  const shown = view ?? kept;

  // A screen reader hears a new item, once, politely.
  const label =
    shown &&
    words.item(
      shown.title,
      shown.where,
      shown.isPlaying ? words.playing : words.paused,
    );
  const [heard, setHeard] = useState({ id: "", label: "" });
  if (view && view.id !== heard.id && label) {
    setHeard({ id: view.id, label });
  }

  return (
    <section
      lang={language}
      aria-label={words.bar}
      className="notification-bar"
      inert={props.isVeiled}
    >
      <span className="sr-only" aria-live="polite">
        {heard.label}
      </span>
      {shown && (
        <button
          type="button"
          aria-label={label}
          className={
            isPhone ? "notification-bar-tab frosted" : "notification-bar-tab"
          }
          data-leaving={view ? undefined : ""}
          onClick={() => {
            const opens = shown.opens;
            const tile =
              opens &&
              (tiles.find(
                (each) =>
                  each.deviceId === opens.device &&
                  each.capabilityId === opens.capability,
              ) ??
                tiles.find((each) => each.deviceId === opens.device));
            if (tile) props.open(tile);
          }}
        >
          <span
            key={shown.id}
            className="flex min-w-0 animate-in items-center gap-2.5 fade-in duration-300"
          >
            <Picture hash={shown.artwork} isPlaying={shown.isPlaying} />
            <span className="flex min-w-0 flex-col text-left">
              <span className="truncate text-sm leading-5">{shown.title}</span>
              {shown.where && (
                <span className="truncate text-xs leading-4 text-[var(--graphite-on-carbon)]">
                  {shown.where}
                </span>
              )}
            </span>
          </span>
        </button>
      )}
    </section>
  );
}

// The picture of what plays, 32 px with small corners, and the playing
// bars over it on a wash while it plays.
function Picture(props: { hash: string | undefined; isPlaying: boolean }) {
  const found = useArtwork(props.hash);
  const [failed, setFailed] = useState<string | null>(null);
  const url = found && found !== "missing" ? found.url : null;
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
      {props.isPlaying && (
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
