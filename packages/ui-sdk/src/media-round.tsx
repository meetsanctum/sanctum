import type { DeviceType } from "@meetsanctum/app-sdk";
import { Speaker, Tv, TvMinimalPlay, type LucideIcon } from "lucide-react";
import {
  type ComponentType,
  createContext,
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

import { Marquee } from "./marquee";
import type { Tile } from "./tiles";

// A media player's tile in place of a round: the icon of what the device is,
// with no round behind it, while nothing plays, and the picture of what plays
// while it plays or is paused, with bars moving over it while it plays. The
// picture comes in as a round and becomes a square as one shape: a disc
// inside a rounded square that clips it, which grows until it fills the
// square's corners, while what it holds is scaled back the other way, so it
// stays put, and cross-fades. Under it the name rises to make room for what
// plays. Only transform and opacity change, so the compositor alone draws the
// change; under Reduce motion the round and the picture only cross-fade
// (theme.css, .media-round).

/**
 * Draws the picture a media player's state names, filling its box. Only the
 * shell can fetch a picture from the core, so it gives this; without it a
 * tile shows the round's fill in its place.
 */
export type TileArtwork = ComponentType<{ artwork: string | undefined }>;

const TileArtworkContext = createContext<TileArtwork | null>(null);

export function TileArtworkProvider(props: {
  artwork: TileArtwork;
  children: ReactNode;
}) {
  return (
    <TileArtworkContext.Provider value={props.artwork}>
      {props.children}
    </TileArtworkContext.Provider>
  );
}

/**
 * Four thin bars that rise and fall over the picture of what plays, as on
 * the notification bar's. They aren't the sound's levels. `still` holds
 * them where they are, as when it pauses; under Reduce motion they stand
 * still at mixed heights.
 */
export function PlayingBars(props: { still?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-still={props.still ? "" : undefined}
      className={`playing-bars ${props.className ?? ""}`}
    >
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

// What the round shows while nothing plays, by the type the device is
// shown as.
const deviceIcon = (type: DeviceType | undefined): LucideIcon =>
  type === "tv"
    ? Tv
    : type === "speaker" || type === "smart-speaker"
      ? Speaker
      : TvMinimalPlay;

// The shape transition's duration in ms, shared through --media-shape-duration.
// Entering the picture has no delay, so the bars come in as the shape settles.
const shapeChange = 1_400;

export function MediaRound(props: { tile: Tile }) {
  const { media } = props.tile;
  const Artwork = useContext(TileArtworkContext);
  const showing = media?.showsPicture === true;
  const playing = showing && media?.playing === true;
  // The picture stays while it fades out, though the player no longer
  // names it.
  const [held, setHeld] = useState(showing ? media?.artwork : undefined);
  if (showing && media?.artwork !== held) setHeld(media?.artwork);
  useEffect(() => {
    if (showing || held === undefined) return;
    const timer = setTimeout(() => setHeld(undefined), shapeChange);
    return () => clearTimeout(timer);
  }, [showing, held]);
  // The bars come in once the round has become the picture, and at once
  // when it plays again after a pause. A tile drawn already showing has
  // nothing to wait for.
  const [settled, setSettled] = useState(showing);
  useEffect(() => {
    if (!showing) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), shapeChange);
    return () => clearTimeout(timer);
  }, [showing]);
  const Icon = deviceIcon(media?.type);
  return (
    <span
      aria-hidden="true"
      data-showing={showing ? "" : undefined}
      data-playing={playing && settled ? "" : undefined}
      className="media-round"
      style={{ "--media-shape-duration": `${shapeChange}ms` } as CSSProperties}
    >
      <span className="media-round-disc">
        <span className="media-round-inner">
          <span className="media-round-icon">
            <Icon aria-hidden="true" className="size-[18px]" />
          </span>
          <span className="media-round-picture">
            {Artwork && (showing || held !== undefined) ? (
              <Artwork artwork={held} />
            ) : null}
          </span>
          <span className="media-round-wash" />
          <PlayingBars still={!playing} />
        </span>
      </span>
    </span>
  );
}

/**
 * A media player's name and, under it, what plays or what is wrong. While
 * there is nothing to say the line is empty and the name sits in the
 * middle; the line keeps its last words while it fades. What plays
 * scrolls where it is too long for the tile.
 */
export function MediaText(props: {
  name: string;
  status: string;
  scrolls: boolean;
  statusLook: string;
}) {
  const [held, setHeld] = useState(props.status);
  if (props.status && props.status !== held) setHeld(props.status);
  const lined = props.status !== "";
  return (
    <span
      data-lined={lined ? "" : undefined}
      className="media-text relative flex min-w-0 flex-col gap-px leading-tight"
    >
      <span className="media-name truncate text-sm font-medium">
        {props.name}
      </span>
      <span aria-hidden={lined ? undefined : true} className="media-line">
        {lined && props.scrolls ? (
          <Marquee text={held} className={props.statusLook} />
        ) : (
          <span className={`block min-h-lh truncate ${props.statusLook}`}>
            {held}
          </span>
        )}
      </span>
    </span>
  );
}
