import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import { Button, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { useArtwork } from "./artwork";
import { useHomeDevices } from "./home-devices";
import { isMedia } from "./media";
import { missingArtwork } from "./media-detail";
import { isShownOn, type BarPage } from "./notification-bar-items";
import {
  SanctumContent,
  sanctumLabel,
  sanctumView,
  type SanctumView,
} from "./notification-bar-sanctum";
import { notificationBarWords } from "./notification-bar-words";

// The notification bar: a tab that rises out of the window's frame at the
// bottom of the page when something is under way, and sinks back when
// nothing is left (notification-bar.css). It shows the front item that
// belongs to the page, and pressing it only ever opens a page. Something
// playing shows its picture, with bars moving over it while it plays,
// what plays and where: its room by name, or from two rooms on a count.
// Sanctum's own items, its apps starting and its update, say how far they
// have come (notification-bar-sanctum.tsx). Every veil covers it, as it
// covers the page.

/** Whether the bar has something to show on a page. */
export function hasBarItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): boolean {
  return frontItem(items, page) !== undefined;
}

function frontItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): NotificationBarItem | undefined {
  return items.find((item) => isShownOn(item, page));
}

type PlayingView = {
  kind: "playing";
  id: string;
  title: string;
  where: string | null;
  artwork: string | undefined;
  isPlaying: boolean;
  /** The player whose page it opens. */
  opens: { device: string; capability: string } | undefined;
};

type View = PlayingView | SanctumView;

// How long the tab takes to sink, which keeps what it showed meanwhile.
const sinkMs = 300;

export function NotificationBar(props: {
  items: readonly NotificationBarItem[];
  page: BarPage;
  isPlace: boolean;
  isVeiled: boolean;
  /** Opens a player's page. */
  open: (tile: Tile) => void;
  /** Opens Updates in Settings → System. */
  openUpdates: () => void;
  /** Opens Settings → Apps. */
  openApps: () => void;
}) {
  const { language, words } = useWords(notificationBarWords);
  const { devices, tiles, places } = useHomeDevices();
  const item = frontItem(props.items, props.page);

  let view: View | undefined;
  if (item && item.kind !== "playing") {
    view = sanctumView(item, language, words);
  } else if (item) {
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
      kind: "playing",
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
  const artwork = useArtwork(
    shown?.kind === "playing" ? shown.artwork : undefined,
  );
  const opens = view?.kind === "playing" ? view.opens : undefined;
  const tile =
    opens &&
    tiles.find(
      (each) =>
        each.kind === "media" &&
        each.deviceId === opens.device &&
        each.capabilityId === opens.capability,
    );

  const label =
    shown &&
    (shown.kind === "sanctum"
      ? sanctumLabel(shown)
      : words.item(
          shown.title,
          shown.where,
          shown.isPlaying ? words.playing : words.paused,
        ));
  // Pressing it opens its page; something playing waits for its player's
  // tile.
  const press =
    view?.kind === "sanctum"
      ? view.opens === "apps"
        ? props.openApps
        : props.openUpdates
      : tile
        ? () => props.open(tile)
        : undefined;

  // A screen reader hears each new item once, and each step of Sanctum's
  // own as it comes, though not every count or share along the way. A
  // failed update it hears at once. Keep the live regions outside the
  // inert bar so it can hear an item as soon as the veil lifts.
  const heardKey =
    view && (view.kind === "sanctum" ? `${view.id}:${view.mark}` : view.id);
  const [heard, setHeard] = useState({ key: "", label: "", isUrgent: false });
  if (!props.isVeiled && view && heardKey !== heard.key && label) {
    setHeard({
      key: heardKey!,
      label,
      isUrgent: view.kind === "sanctum" && view.isUrgent,
    });
  } else if (!view && heard.key) {
    setHeard({ key: "", label: "", isUrgent: false });
  } else if (props.isVeiled && heard.label) {
    setHeard({ ...heard, label: "" });
  }

  return (
    <>
      <span lang={language} className="sr-only" aria-live="polite">
        <span key={heard.key}>{heard.isUrgent ? "" : heard.label}</span>
      </span>
      <span lang={language} className="sr-only" aria-live="assertive">
        <span key={heard.key}>{heard.isUrgent ? heard.label : ""}</span>
      </span>
      <section
        lang={language}
        aria-label={words.bar}
        className="notification-bar"
        inert={props.isVeiled}
      >
        {shown && (
          <Button
            type="button"
            variant="notification"
            size="notification"
            aria-label={label}
            className="notification-bar-tab"
            data-glass={props.isPlace ? "" : undefined}
            data-leaving={view ? undefined : ""}
            aria-disabled={press ? undefined : true}
            tabIndex={press ? undefined : -1}
            onClick={press}
          >
            <span
              key={shown.id}
              className="flex min-w-0 animate-in items-center gap-2.5 fade-in duration-300"
            >
              {shown.kind === "sanctum" ? (
                <SanctumContent view={shown} />
              ) : (
                <>
                  <Picture
                    url={artwork && artwork !== "missing" ? artwork.url : null}
                    isPlaying={shown.isPlaying}
                  />
                  <span className="flex min-w-0 flex-col text-left">
                    <span className="truncate text-sm leading-5">
                      {shown.title}
                    </span>
                    {shown.where && (
                      <span className="truncate text-xs leading-4 text-[var(--graphite-on-carbon)]">
                        {shown.where}
                      </span>
                    )}
                  </span>
                </>
              )}
            </span>
          </Button>
        )}
      </section>
    </>
  );
}

// The picture of what plays, 32 px with small corners, and the playing
// bars over it on a wash while it plays.
function Picture({
  url,
  isPlaying,
}: {
  url: string | null;
  isPlaying: boolean;
}) {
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
      {isPlaying && (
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
