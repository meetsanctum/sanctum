import type { DeviceInfo, MediaCommand } from "@meetsanctum/app-sdk";
import { Button, LevelSlider, useShowFailed } from "@meetsanctum/ui-sdk";
import {
  createLucideIcon,
  Mic,
  MicOff,
  Minus,
  Pause,
  Play,
  Plus,
  Power,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { canPlayPause, isPlaying, type Media } from "./media";

// A media player's pages in its detail, on the veil's glass with no card:
// Playing, what it plays with its controls; a TV's Remote, its power above
// its volume's buttons; a speaker's Volume, mute and, on a smart speaker,
// its microphones' mute above its level. Off or
// with nothing to play, Playing keeps its layout, dimmed and empty, so it
// shows what it will hold. Power is on Remote only.

/** A remote, which Lucide has none for: its body with a button near the top. */
export const RemoteIcon = createLucideIcon("remote", [
  ["rect", { x: "7", y: "2", width: "10", height: "20", rx: "3", key: "body" }],
  ["circle", { cx: "12", cy: "7.5", r: "2", key: "pad" }],
  ["path", { d: "M12 13h.01", key: "one" }],
  ["path", { d: "M12 16.5h.01", key: "two" }],
]);

type Props = {
  name: string;
  device: DeviceInfo;
  capability: Media;
  /** Offline: shown, with nothing to press. */
  disabled: boolean;
  failures?: number;
  onCommand: (command: MediaCommand) => void;
};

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

// What plays, under its title: a show's season and episode, a song's artist
// and album, and the app playing it.
function aboutWhatPlays(capability: Media): string | null {
  const state = capability.state;
  const media = state?.media;
  const episode =
    media?.season !== undefined && media.episode !== undefined
      ? `Season ${media.season}, episode ${media.episode}`
      : null;
  const parts = [
    media?.series ?? null,
    episode,
    episode ? null : (media?.artist ?? null),
    episode ? null : (media?.album ?? null),
    state?.app?.name ?? null,
  ].filter((each): each is string => each !== null && each !== media?.title);
  return parts.length > 0 ? [...new Set(parts)].join(" · ") : null;
}

// A picture the shell draws for something playing that has none to show,
// because its player gave none, the core refused it or it didn't load:
// warm, so it reads as something playing, not as nothing. The veil takes
// its colour as it would one taken from a picture.
const missingArtwork =
  "radial-gradient(55% 60% at 36% 38%, rgb(226 84 112 / 80%) 0%, transparent 70%), radial-gradient(45% 50% at 86% 90%, rgb(242 166 92 / 90%) 0%, transparent 72%), linear-gradient(150deg, #7c2438 0%, #882a44 55%, #6f2136 100%)";
export const missingArtworkTint = "oklch(0.42 0.12 12)";

// The picture of what plays, in its own shape (`--artwork-shape`, which
// Playing sets), as wide as its column and no taller than the room Playing
// leaves it (`--artwork-room`). The placeholder is warm if artwork is
// missing and grey while it loads or nothing plays.
function Artwork(props: {
  shape: number;
  nothing: boolean;
  isMissing: boolean;
  url: string | null;
  onShape: (url: string, ratio: number) => void;
  onError: (url: string) => void;
}) {
  const picture = props.nothing ? null : props.url;
  const frame = {
    style: { aspectRatio: props.shape } as CSSProperties,
    className:
      "w-[min(100%,calc(var(--artwork-room)*var(--artwork-shape)))] rounded-xl",
  };
  if (picture) {
    return (
      <img
        src={picture}
        alt=""
        onError={() => props.onError(picture)}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          if (naturalWidth > 0 && naturalHeight > 0) {
            props.onShape(picture, naturalWidth / naturalHeight);
          }
        }}
        style={frame.style}
        className={`${frame.className} block object-cover`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      style={{
        ...frame.style,
        background:
          !props.nothing && props.isMissing
            ? missingArtwork
            : "radial-gradient(70% 90% at 22% 18%, rgb(255 255 255 / 16%) 0%, transparent 60%), radial-gradient(60% 80% at 85% 90%, rgb(120 128 150 / 28%) 0%, transparent 65%), linear-gradient(150deg, #55585f 0%, #3a3c41 55%, #2e2f33 100%)",
      }}
      className={frame.className}
    />
  );
}

// What plays, by its title over what it is from, larger on a wide page.
function Heading(props: { title: string | null; about: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 @min-[480px]:gap-1">
      {props.title && (
        <p className="m-0 text-[22px] leading-7 font-medium text-balance @min-[480px]:text-[30px] @min-[480px]:leading-9">
          {props.title}
        </p>
      )}
      {props.about && (
        <p className="m-0 text-[15px] leading-5 text-white/64 @min-[480px]:text-lg @min-[480px]:leading-6">
          {props.about}
        </p>
      )}
    </div>
  );
}

// Where it is in what plays: a bar, the clock under it hanging below the
// bar's own line, so what is laid out by the bar lines up with the bar
// itself. Where the player seeks, the bar is a slider. Both are larger on a
// wide page.
function Timeline(
  props: Pick<Props, "capability" | "failures" | "name" | "onCommand"> & {
    canControl: boolean;
  },
) {
  const { capability, onCommand } = props;
  const position = usePosition(capability);
  const duration = capability.state?.media?.duration;
  const canSeek =
    props.canControl &&
    duration !== undefined &&
    duration > 0 &&
    capability.features.playback.includes("seek");
  const [seeking, setSeeking] = useState<number | null>(null);
  const seekPointer = useRef<number | null>(null);
  const seekTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shownAt = canSeek ? (seeking ?? position) : position;
  const hasPosition = props.canControl && shownAt !== null;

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
      className={`relative isolate h-1.5 rounded-full bg-white/22 @min-[480px]:h-2 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 ${duration === undefined || !props.canControl ? "opacity-45" : ""}`}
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
            aria-label={`Where ${props.name} is`}
            aria-valuetext={`${clock(shownAt ?? 0)} of ${clock(duration)}`}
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
        <span>{hasPosition ? clock(shownAt) : "–:––"}</span>
        <span>
          {duration !== undefined && hasPosition
            ? `−${clock(duration - shownAt)}`
            : "–:––"}
        </span>
      </div>
    </div>
  );
}

function seekAt(event: PointerEvent<HTMLDivElement>, duration: number) {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const position = ((event.clientX - left) / (width || 1)) * duration;
  return Math.min(duration, Math.max(0, Math.round(position)));
}

// Play or pause in the middle, between previous and next where the player
// skips: spread across a narrow page, and grouped under the bar's middle,
// larger, on a wide one.
function Transport(props: {
  name: string;
  playback: Readonly<Media["features"]["playback"]>;
  isPlaying: boolean;
  canControl: boolean;
  canToggle: boolean;
  onToggle: () => void;
  onCommand: (command: MediaCommand) => void;
}) {
  const skip = (step: "previous" | "next") =>
    props.playback.includes(step) && (
      <Button
        variant="ghost"
        size="playback-skip"
        aria-label={step === "previous" ? "Previous" : "Next"}
        disabled={!props.canControl}
        onClick={() => props.onCommand({ playback: step })}
      >
        {step === "previous" ? (
          <SkipBack aria-hidden="true" fill="currentColor" />
        ) : (
          <SkipForward aria-hidden="true" fill="currentColor" />
        )}
      </Button>
    );
  const hasSkipButtons =
    props.playback.includes("previous") || props.playback.includes("next");
  return (
    <div
      className={`flex items-center px-4 @min-[480px]:justify-center @min-[480px]:gap-14 @min-[480px]:px-0 ${hasSkipButtons ? "justify-between" : "justify-center"}`}
    >
      {skip("previous")}
      <Button
        variant="glass"
        size="playback-toggle"
        aria-label={`${props.isPlaying ? "Pause" : "Play"} ${props.name}`}
        disabled={!props.canToggle}
        onClick={props.onToggle}
      >
        {props.isPlaying ? (
          <Pause aria-hidden="true" fill="currentColor" />
        ) : (
          <Play aria-hidden="true" fill="currentColor" />
        )}
      </Button>
      {skip("next")}
    </div>
  );
}

/**
 * Playing: what plays and its controls, side by side on a landscape screen,
 * one layout for every player and whatever it plays: a song, a show, a film
 * or nothing.
 */
export function MediaPlaying(
  props: Props & {
    artwork: string | null;
    isArtworkMissing: boolean;
    onArtworkError: (url: string) => void;
  },
) {
  const { capability, onCommand } = props;
  const state = capability.state;
  const playing = isPlaying(capability);
  const nothing = !state || state.on === false || state.activity === "idle";
  const canControl = !props.disabled && !nothing;
  const canToggle = !props.disabled && canPlayPause(capability);
  const page = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const title = nothing ? null : (state?.media?.title ?? null);
  const about = nothing ? null : aboutWhatPlays(capability);
  const square =
    state?.media?.type === "music" ||
    (state?.media?.type === undefined &&
      (props.device.type === "speaker" ||
        props.device.type === "smart-speaker"));
  // The picture's shape: its own once it has loaded, otherwise a song's
  // square or a film's or a show's screen. The stacked layout sizes the
  // picture's row by it, so Playing holds it rather than the picture.
  const [loaded, setLoaded] = useState<{ url: string; ratio: number } | null>(
    null,
  );
  const picture = nothing ? null : props.artwork;
  const shape =
    (picture !== null && loaded?.url === picture && loaded.ratio) ||
    (square ? 1 : 16 / 9);
  const onShape = useCallback(
    (url: string, ratio: number) => setLoaded({ url, ratio }),
    [],
  );

  useEffect(() => {
    const panel = controls.current;
    const grid = panel?.parentElement;
    if (!panel || !grid || typeof ResizeObserver === "undefined") return;

    // Keep the controls' full height in the grid's minimum so growing
    // content resizes the scroll area even after the picture stops shrinking.
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize?.[0]?.blockSize ?? panel.offsetHeight;
      grid.style.setProperty("--playing-controls-height", `${height}px`);
    });
    observer.observe(panel, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  // Space is a shortcut only while Playing is the visible page.
  const toggle = useRef<(() => void) | null>(null);
  toggle.current = canToggle
    ? () => onCommand({ activity: playing ? "paused" : "playing" })
    : null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== " " ||
        event.repeat ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !toggle.current ||
        !page.current ||
        page.current.closest('[inert], [role="dialog"][data-state="closed"]')
      )
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        (target.closest('[role="dialog"]') !==
          page.current.closest('[role="dialog"]') ||
          target.closest(
            'input, textarea, select, button, a[href], summary, [contenteditable], [role="button"], [role="slider"]',
          ))
      )
        return;
      event.preventDefault();
      toggle.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      ref={page}
      className="@container flex w-[min(86vw,1400px)] max-w-full flex-col items-center"
    >
      {/* Side by side on a landscape screen at least 1024 px wide: the
          page spans 86% of it, up to 1400 px, the controls on 60% and the
          picture on 40%. Both columns are sized by the screen alone, so the
          bar keeps one length and one place whatever plays. Otherwise the
          picture is on top, the column no wider than 640 px, and its row
          takes the height the controls leave, however many lines the title
          takes: the column is held to the scroll area's height (cqh), and
          the picture's row gives way first, from the picture's full size
          (at most max(180px, 100dvh − 560px)) down to 120 px, or less if
          the picture already fills its width. The grid grows if the rows
          still need more height so the scroll area measures the full page.
          The grid's minimum includes the 8 px top padding and 20 px gap.
          The controls hold the page's 40 px of room under them (pb-10,
          which -mb-10 lays over the page's own), so they still end 40 px
          above the scroll area's edge. */}
      <div
        style={{ "--artwork-shape": shape } as CSSProperties}
        className="-mb-10 grid max-h-[calc(100cqh-2.5rem)] min-h-[calc(var(--artwork-min)+var(--playing-controls-height,0px)+var(--spacing)*7)] w-full max-w-160 grid-cols-1 grid-rows-[minmax(var(--artwork-min),var(--artwork-fit))_auto] items-center gap-5 px-1 pt-2 [--artwork-fit:min(max(180px,calc(100dvh-560px)),calc((min(100cqw,40rem)-0.5rem)/var(--artwork-shape)))] [--artwork-min:min(120px,var(--artwork-fit))] @min-[880px]:landscape:mb-0 @min-[880px]:landscape:max-h-none @min-[880px]:landscape:min-h-0 @min-[880px]:landscape:max-w-none @min-[880px]:landscape:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @min-[880px]:landscape:grid-rows-none @min-[880px]:landscape:gap-14 @min-[880px]:landscape:pt-0"
      >
        {/* The bar is on the picture's middle line whatever is above or
            below it: the rows above and below the bar are as tall as each
            other, and the column is as tall as the picture. What plays
            sits above the bar, 36 px from it, the buttons below. */}
        <div
          ref={controls}
          className="flex min-w-0 flex-col pb-10 @min-[880px]:landscape:pb-0 @min-[880px]:landscape:grid @min-[880px]:landscape:grid-rows-[1fr_auto_1fr] @min-[880px]:landscape:self-stretch"
        >
          {(title || about) && (
            <div className="pb-5 @min-[480px]:pb-7 @min-[880px]:landscape:self-end @min-[880px]:landscape:pb-9">
              <Heading title={title} about={about} />
            </div>
          )}
          <div className="@min-[880px]:landscape:row-start-2">
            <Timeline
              capability={capability}
              canControl={canControl}
              failures={props.failures}
              name={props.name}
              onCommand={onCommand}
            />
          </div>
          {/* Below the bar's clock: 4 px, its 16 px line and 20 px; on a
              wide page 8 px, its 20 px line and 24 px. */}
          <div className="mt-10 @min-[480px]:mt-13 @min-[880px]:landscape:row-start-3 @min-[880px]:landscape:self-start">
            <Transport
              name={props.name}
              playback={capability.features.playback}
              isPlaying={playing}
              canControl={canControl}
              canToggle={canToggle}
              onToggle={() => toggle.current?.()}
              onCommand={onCommand}
            />
          </div>
        </div>
        {/* Stacked, the picture fills its row's height (its own cqh);
            side by side, the screen's height less the page's header and
            tabs. */}
        <div className="order-first grid place-items-center self-stretch @container-size [--artwork-room:100cqh] @min-[880px]:landscape:order-none @min-[880px]:landscape:[container-type:normal] @min-[880px]:landscape:[--artwork-room:max(120px,calc(100dvh-280px))]">
          <Artwork
            key={props.artwork}
            shape={shape}
            nothing={nothing}
            isMissing={props.isArtworkMissing}
            url={props.artwork}
            onShape={onShape}
            onError={props.onArtworkError}
          />
        </div>
      </div>
    </div>
  );
}

// A small round toggle above a page's volume: a TV's power, a speaker's
// mute, White while on or muted.
function Toggle(props: {
  label: string;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  /** Taps that didn't work, each shown once: a red wash and a shake. */
  failures?: number;
  children: ReactNode;
}) {
  const { surface, wash } = useShowFailed(props.failures);
  return (
    <Button
      ref={surface}
      variant="glass"
      size="round"
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
      className="relative"
    >
      <span
        ref={wash}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-(--danger) opacity-0"
      />
      <span className="relative grid place-items-center">{props.children}</span>
    </Button>
  );
}

// The volume's + over its −, one shape the size of the volume's level, for
// a player that can only step it. Holding either repeats it.
function VolumeSteps(props: {
  name: string;
  disabled: boolean;
  onStep: (step: "up" | "down") => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const pointer = useRef<number | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pointer.current = null;
  };
  useEffect(() => stop, []);
  const holding = (step: "up" | "down") => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      // A hold is the button's own, never the pages' swipe.
      event.stopPropagation();
      if (props.disabled || event.button !== 0 || event.isPrimary === false)
        return;
      if (pointer.current !== null) return;
      repeated.current = false;
      pointer.current = event.pointerId;
      const button = event.currentTarget;
      const again = (wait: number) => {
        timer.current = setTimeout(() => {
          if (
            button.disabled ||
            button.closest('[inert], [role="dialog"][data-state="closed"]')
          ) {
            stop();
            return;
          }
          repeated.current = true;
          props.onStep(step);
          again(300);
        }, wait);
      };
      again(400);
    },
    onPointerUp: endHold,
    onPointerLeave: endHold,
    onPointerCancel: endHold,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0 || !repeated.current) props.onStep(step);
    },
  });
  const endHold = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current === event.pointerId) stop();
  };
  return (
    <div
      role="group"
      aria-label={`${props.name} volume`}
      className="flex flex-col"
    >
      <Button
        variant="glass"
        size="step"
        aria-label="Turn the volume up"
        disabled={props.disabled}
        {...holding("up")}
      >
        <Plus aria-hidden="true" />
      </Button>
      <Button
        variant="glass"
        size="step"
        aria-label="Turn the volume down"
        disabled={props.disabled}
        {...holding("down")}
      >
        <Minus aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * Remote, a TV's second page: its power, and a smart speaker's microphones'
 * mute beside it, above its volume's + and −, which stay in their place,
 * dimmed, while the TV is off or where it has no volume to step, so every
 * TV's Remote looks alike.
 */
export function MediaRemote(props: Props & { microphones?: ReactNode }) {
  const { capability, microphones, onCommand } = props;
  const on = capability.state?.on === true;
  const { volume } = capability.features;
  return (
    <div className="mt-4 flex flex-col items-center gap-5">
      {(capability.features.power || microphones) && (
        <div className="flex gap-5">
          {capability.features.power && (
            <Toggle
              label={`${on ? "Turn off" : "Turn on"} ${props.name}`}
              pressed={on}
              disabled={props.disabled}
              onClick={() => onCommand({ on: !on })}
            >
              <Power aria-hidden="true" />
            </Toggle>
          )}
          {microphones}
        </div>
      )}
      <VolumeSteps
        name={props.name}
        disabled={
          props.disabled || capability.state?.on === false || volume === null
        }
        onStep={(volumeStep) => onCommand({ volumeStep })}
      />
    </div>
  );
}

// Microphone mute shows what the speaker last reported while a change is
// on its way. A failed change shakes the button and announces it, unless the
// speaker has meanwhile reported what was asked.
export function MicrophonesToggle(props: {
  name: string;
  muted: boolean;
  disabled: boolean;
  onMute: (muted: boolean, onFailure: () => void) => void;
}) {
  const { muted } = props;
  // What the speaker last reported, for a failure that answers later.
  const reported = useRef(muted);
  useEffect(() => {
    reported.current = muted;
  }, [muted]);
  // Each failure is a new element, so the same words are announced again.
  const [announcement, setAnnouncement] = useState<{
    count: number;
    words: string;
  }>();
  return (
    <>
      <Toggle
        label={`Mute ${props.name}'s microphones`}
        pressed={muted}
        disabled={props.disabled}
        failures={announcement?.count}
        onClick={() => {
          const requested = !muted;
          props.onMute(requested, () => {
            if (reported.current === requested) return;
            setAnnouncement((before) => ({
              count: (before?.count ?? 0) + 1,
              words: `${props.name}'s microphones weren't ${requested ? "muted" : "unmuted"}.`,
            }));
          });
        }}
      >
        {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </Toggle>
      <span role="alert" className="sr-only">
        {announcement && (
          <span key={announcement.count}>{announcement.words}</span>
        )}
      </span>
    </>
  );
}

/**
 * Volume, a speaker's second page: mute, and a smart speaker's microphones'
 * mute beside it where Sanctum can mute them, above its level, as Remote is
 * laid out. A speaker with no volume to set shows its level dimmed in its
 * place.
 */
export function MediaVolume(props: Props & { microphones?: ReactNode }) {
  const { capability, microphones, onCommand } = props;
  const muted = capability.state?.muted === true;
  return (
    <div className="mt-4 flex flex-col items-center gap-5">
      {(capability.features.mute || microphones) && (
        <div className="flex gap-5">
          {capability.features.mute && (
            <Toggle
              label={`Mute ${props.name}`}
              pressed={muted}
              disabled={props.disabled}
              onClick={() => onCommand({ muted: !muted })}
            >
              {muted ? (
                <VolumeX aria-hidden="true" />
              ) : (
                <Volume2 aria-hidden="true" />
              )}
            </Toggle>
          )}
          {microphones}
        </div>
      )}
      {capability.features.volume !== "steps" ? (
        // Dimmed as a disabled button is, where there's no level to set.
        <div
          className={
            capability.features.volume === null ? "opacity-50" : undefined
          }
        >
          <LevelSlider
            label={`${props.name} volume`}
            level={capability.state?.volume ?? 0}
            fill="#ffffff"
            valueText={(level) => `${level}%`}
            disabled={props.disabled || capability.features.volume === null}
            failures={props.failures}
            onLevel={(volume) => onCommand({ volume })}
          />
        </div>
      ) : (
        <VolumeSteps
          name={props.name}
          disabled={props.disabled}
          onStep={(volumeStep) => onCommand({ volumeStep })}
        />
      )}
    </div>
  );
}
