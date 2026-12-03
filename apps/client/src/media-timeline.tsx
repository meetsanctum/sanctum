import type { MediaCommand } from "@meetsanctum/app-sdk";
import { useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { takesNow, type Media } from "./media";
import { mediaWords } from "./media-words";

// A media player's timeline on its Playing page (media-detail.tsx): where
// it is in what plays, counted on each second while it plays, and where
// the player seeks, a slider to move it.

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
};

// Where it is in what plays, counted on from when the player said so while
// it plays, each second.
function usePosition(capability: Media): number | null {
  // The reported position belongs to the reported activity, even while a
  // command is still waiting for the player to switch between play and pause.
  const { observed } = capability;
  const media = observed?.media;
  const isAdvancing =
    observed?.on !== false &&
    observed?.activity === "playing" &&
    media?.position !== undefined;
  const positionAt = media?.positionAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isAdvancing || !positionAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isAdvancing, positionAt]);
  if (media?.position === undefined) return null;
  const since =
    isAdvancing && positionAt
      ? Math.max(0, (now - Date.parse(positionAt)) / 1000)
      : 0;
  const at = media.position + since;
  return media.duration === undefined ? at : Math.min(at, media.duration);
}

// Where it is in what plays: a bar, the clock under it hanging below the
// bar's own line, so what is laid out by the bar lines up with the bar
// itself. Where the player seeks, the bar is a slider. Both are larger on a
// wide page.
export function Timeline(props: {
  name: string;
  capability: Media;
  failures?: number;
  canControl: boolean;
  onCommand: (command: MediaCommand) => void;
}) {
  const { capability, onCommand } = props;
  const { words } = useWords(mediaWords);
  const position = usePosition(capability);
  const duration = capability.state?.media?.duration;
  const canSeek =
    props.canControl &&
    duration !== undefined &&
    duration > 0 &&
    takesNow(capability, "seek");
  const [seeking, setSeeking] = useState<number | null>(null);
  const seekPointer = useRef<number | null>(null);
  const seekTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shownAt = canSeek ? (seeking ?? position) : position;
  const hasPosition = props.canControl && shownAt !== null;
  // A live stream, such as a radio station, has no place or length: it says
  // Live where the time would be, so the empty bar doesn't read as missing.
  // The bar is as faint as one dimmed, and Live keeps its full colour.
  const isLive =
    props.canControl && capability.state?.media?.live === true && !hasPosition;

  useEffect(() => {
    if (canSeek) return;
    seekPointer.current = null;
    clearTimeout(seekTimeout.current);
    setSeeking(null);
  }, [canSeek]);
  useEffect(() => {
    if (seekPointer.current === null) setSeeking(null);
  }, [
    capability.observed?.media?.position,
    capability.observed?.media?.positionAt,
    props.failures,
  ]);
  useEffect(() => () => clearTimeout(seekTimeout.current), []);

  const seek = (to: number) => {
    setSeeking(to);
    clearTimeout(seekTimeout.current);
    seekTimeout.current = setTimeout(() => setSeeking(null), 3000);
    onCommand({ position: to });
  };
  const cancelSeek = (event: PointerEvent<HTMLDivElement>) => {
    if (seekPointer.current !== event.pointerId) return;
    seekPointer.current = null;
    setSeeking(null);
  };

  return (
    <div
      className={`relative isolate h-1.5 rounded-full @min-[480px]:h-2 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 ${isLive ? "bg-white/10" : "bg-white/22"} ${(duration === undefined || !props.canControl) && !isLive ? "opacity-45" : ""}`}
    >
      {duration !== undefined && hasPosition && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 rounded-full bg-white"
          style={{ width: `${(shownAt / (duration || 1)) * 100}%` }}
        />
      )}
      {canSeek && (
        <div
          onPointerDown={(event) => {
            event.stopPropagation();
            if (
              event.button !== 0 ||
              event.isPrimary === false ||
              seekPointer.current !== null
            )
              return;
            // Use the visible rail's coordinates in every browser,
            // including when the drag begins away from the thumb.
            clearTimeout(seekTimeout.current);
            seekPointer.current = event.pointerId;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            setSeeking(seekAt(event, duration));
          }}
          onPointerMove={(event) => {
            if (seekPointer.current !== event.pointerId) return;
            setSeeking(seekAt(event, duration));
          }}
          onPointerUp={(event) => {
            if (seekPointer.current !== event.pointerId) return;
            seekPointer.current = null;
            seek(seekAt(event, duration));
          }}
          onPointerCancel={cancelSeek}
          onLostPointerCapture={cancelSeek}
          className="absolute inset-x-0 -top-2 z-10 h-6 w-full cursor-pointer [touch-action:none]"
        >
          <input
            type="range"
            min={0}
            max={duration}
            step={1}
            value={shownAt ?? 0}
            aria-label={words.whereIs(props.name)}
            aria-valuetext={words.positionOf(
              clock(shownAt ?? 0),
              clock(duration),
            )}
            onChange={(event) => {
              if (seekPointer.current === null) {
                seek(event.currentTarget.valueAsNumber);
              }
            }}
            className="pointer-events-none absolute inset-0 size-full opacity-0"
          />
        </div>
      )}
      {/* The seek hit area sits above the clock where they overlap. */}
      <div className="absolute inset-x-0 top-full mt-1 flex justify-between text-xs text-white/64 tabular-nums @min-[480px]:mt-2 @min-[480px]:text-sm">
        {isLive ? (
          <span className="rounded-xs bg-(--ruby-on-white) px-1.5 text-[11px] leading-4 font-semibold text-white @min-[480px]:text-xs @min-[480px]:leading-5">
            {words.live}
          </span>
        ) : (
          <>
            <span>{hasPosition ? clock(shownAt) : "–:––"}</span>
            <span>
              {duration !== undefined && hasPosition
                ? `−${clock(duration - shownAt)}`
                : "–:––"}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function seekAt(event: PointerEvent<HTMLDivElement>, duration: number) {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const position = ((event.clientX - left) / (width || 1)) * duration;
  return Math.min(duration, Math.max(0, Math.round(position)));
}
