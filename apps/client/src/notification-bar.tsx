import type {
  NotificationBarItem,
  NotificationBarPlaying,
  NotificationBarUpdating,
} from "@meetsanctum/app-sdk";
import { Button, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { Check, CircleAlert, Download, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { useArtwork } from "./artwork";
import { Progress } from "./components/ui/progress";
import { useHomeDevices } from "./home-devices";
import { isMedia } from "./media";
import { missingArtwork } from "./media-detail";
import { showsPlayback, type BarPage } from "./notification-bar-items";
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

function frontItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): NotificationBarPlaying | NotificationBarUpdating | undefined {
  return items.find(
    (item): item is NotificationBarPlaying | NotificationBarUpdating =>
      item.kind === "updating" ||
      (item.kind === "playing" && showsPlayback(item, page)),
  );
}

type View = {
  id: string;
  title: string;
  where: string | null;
  artwork: string | undefined;
  isPlaying: boolean;
  updating?: NotificationBarUpdating;
  /** The player whose page it opens. */
  opens: { device: string; capability: string } | undefined;
};

// How long the tab takes to sink, which keeps what it showed meanwhile.
const sinkMs = 300;

export function NotificationBar(props: {
  items: readonly NotificationBarItem[];
  page: BarPage;
  isPlace: boolean;
  isVeiled: boolean;
  /** Opens a player's page. */
  open: (tile: Tile) => void;
  openUpdates: () => void;
}) {
  const { language, words } = useWords(notificationBarWords);
  const { devices, tiles, places } = useHomeDevices();
  const item = frontItem(props.items, props.page);

  let view: View | undefined;
  if (item?.kind === "playing") {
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
  } else if (item?.kind === "updating") {
    view = {
      id: `${item.id}:${item.step}`,
      title: words.updating[item.step],
      where:
        item.step === "downloading"
          ? words.percent(Math.round((item.share ?? 0) * 100))
          : item.step === "goingBack"
            ? words.goingBack
            : null,
      artwork: undefined,
      isPlaying: false,
      updating: item,
      opens: undefined,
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
  const artwork = useArtwork(shown?.artwork);
  const opens = view?.opens;
  const tile =
    opens &&
    tiles.find(
      (each) =>
        each.kind === "media" &&
        each.deviceId === opens.device &&
        each.capabilityId === opens.capability,
    );
  const onOpen = view?.updating
    ? props.openUpdates
    : tile
      ? () => props.open(tile)
      : undefined;

  // Keep the live region outside the inert bar so a screen reader can
  // hear the update as soon as the veil lifts.
  const label =
    shown &&
    (shown.updating
      ? [shown.title, shown.where].filter(Boolean).join(", ")
      : words.item(
          shown.title,
          shown.where,
          shown.isPlaying ? words.playing : words.paused,
        ));
  const [heard, setHeard] = useState({ id: "", label: "" });
  if (!props.isVeiled && view && view.id !== heard.id && label) {
    setHeard({ id: view.id, label });
  } else if (!view && heard.id) {
    setHeard({ id: "", label: "" });
  } else if (props.isVeiled && heard.label) {
    setHeard({ id: heard.id, label: "" });
  }

  return (
    <>
      <span
        lang={language}
        className="sr-only"
        aria-live={view?.updating?.step === "failed" ? "assertive" : "polite"}
      >
        <span key={heard.id}>{heard.label}</span>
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
            aria-disabled={onOpen ? undefined : true}
            tabIndex={onOpen ? undefined : -1}
            onClick={onOpen}
          >
            <span
              key={shown.id}
              className="flex min-w-0 animate-in items-center gap-2.5 fade-in duration-300"
            >
              {shown.updating ? (
                <UpdateMark step={shown.updating.step} />
              ) : (
                <Picture
                  url={artwork && artwork !== "missing" ? artwork.url : null}
                  isPlaying={shown.isPlaying}
                />
              )}
              <span
                className={
                  shown.updating
                    ? "flex min-w-0 flex-col gap-1 text-left"
                    : "flex min-w-0 flex-col text-left"
                }
              >
                <span className="truncate text-sm leading-5">
                  {shown.title}
                  {shown.updating && shown.where && (
                    <span className="text-[var(--graphite-on-carbon)]">
                      {" "}
                      {shown.where}
                    </span>
                  )}
                </span>
                {!shown.updating && shown.where && (
                  <span className="truncate text-xs leading-4 text-[var(--graphite-on-carbon)]">
                    {shown.where}
                  </span>
                )}
                {shown.updating?.step === "downloading" && (
                  <Progress
                    value={(shown.updating.share ?? 0) * 100}
                    aria-label={shown.title}
                    aria-valuenow={Math.round(
                      (shown.updating.share ?? 0) * 100,
                    )}
                    className="bg-white/14 [&_[data-slot=progress-indicator]]:bg-white"
                  />
                )}
              </span>
            </span>
          </Button>
        )}
      </section>
    </>
  );
}

function UpdateMark({ step }: { step: NotificationBarUpdating["step"] }) {
  const Icon =
    step === "updated"
      ? Check
      : step === "failed" || step === "goingBack"
        ? CircleAlert
        : step === "backingUp"
          ? LoaderCircle
          : Download;
  return (
    <Icon
      aria-hidden="true"
      className={
        step === "backingUp"
          ? "size-8 shrink-0 motion-safe:animate-spin"
          : "size-8 shrink-0"
      }
    />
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
