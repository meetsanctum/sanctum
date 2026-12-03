import type { DeviceInfo, Language, MediaPlayback } from "@meetsanctum/app-sdk";
import { LevelSlider, useWords } from "@meetsanctum/ui-sdk";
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
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { canPlayPause, isPlaying, refusedNow, type Media } from "./media";
import {
  FailedPressAnnouncement,
  FailingButton,
  useFailedPresses,
  type SendCommand,
} from "./media-presses";
import { Timeline } from "./media-timeline";
import { mediaWords } from "./media-words";

type Words = (typeof mediaWords)[Language];

// A media player's pages in its detail, on the veil's glass with no card:
// Playing, what it plays with its controls; a TV's Remote, its power above
// its volume's buttons; a speaker's Volume, mute and, on a smart speaker,
// its microphones' mute above its level. Off or
// with nothing to play, Playing keeps its layout, dimmed and empty, so it
// shows what it will hold. Power is on Remote only. Its words are
// media-words.*.ts'.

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
  onCommand: SendCommand;
};

// What plays, under its title: a show's season and episode, a song's artist
// and album, and the app playing it.
function aboutWhatPlays(words: Words, capability: Media): string | null {
  const state = capability.state;
  const media = state?.media;
  const episode =
    media?.season !== undefined && media.episode !== undefined
      ? words.seasonEpisode(media.season, media.episode)
      : null;
  const episodeIsTitle =
    episode !== null && episode.toLowerCase() === media?.title?.toLowerCase();
  const parts = [
    media?.series ?? null,
    episodeIsTitle ? null : episode,
    episode ? null : (media?.artist ?? null),
    episode ? null : (media?.album ?? null),
    state?.app?.name ?? null,
  ].filter((each): each is string => each !== null && each !== media?.title);
  return parts.length > 0 ? [...new Set(parts)].join(" · ") : null;
}

// A picture the shell draws for something playing that has none to show,
// because its player gave none, the core refused it or it didn't load: in
// colour, violet to magenta and lighter towards the bottom, so it reads as
// something playing, not as nothing. The veil takes its colour as it would
// one taken from a picture.
const missingArtwork =
  "linear-gradient(180deg, rgb(24 8 40 / 60%) 0%, rgb(24 8 40 / 0%) 100%), linear-gradient(90deg, hsl(268 55% 55%) 0%, hsl(308 55% 55%) 100%)";
export const missingArtworkTint = "oklch(0.52 0.18 322)";

// The picture of what plays, in its own shape (`--artwork-shape`, which
// Playing sets), as wide as its column and no taller than the room Playing
// leaves it (`--artwork-room`). The placeholder is in colour if artwork is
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
// Centred over the bar when stacked, like the picture and buttons around
// it; side by side it starts where the bar does.
function Heading(props: { title: string | null; about: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 text-center @min-[480px]:gap-1 @min-[880px]:landscape:text-start">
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

// Play or pause in the middle, between previous and next where the player
// skips: spread across a narrow page, and grouped under the bar's middle,
// larger, on a wide one. What the app playing doesn't take now is dimmed in
// its place, and a screen reader hears why with it.
// Each button shows a press of its own that didn't work (`failed`).
function Transport(props: {
  name: string;
  capability: Media;
  isPlaying: boolean;
  canControl: boolean;
  canToggle: boolean;
  failed: Readonly<Partial<Record<"previous" | "next" | "toggle", number>>>;
  onToggle: () => void;
  onSkip: (step: "previous" | "next") => void;
}) {
  const { words } = useWords(mediaWords);
  const { capability } = props;
  const { playback } = capability.features;
  const why = useId();
  // Dimmed because the app playing doesn't take it, not because nothing
  // plays.
  const refused = (step: MediaPlayback) =>
    props.canControl && refusedNow(capability, step);
  const describedBy = (step: MediaPlayback) =>
    refused(step) ? why : undefined;
  const toggleStep = props.isPlaying ? "pause" : "play";
  // A skip that can be pressed sits in a circle like play/pause's; a dimmed
  // one loses it, so the two tell apart at a glance.
  const skip = (step: "previous" | "next") => {
    const disabled = !props.canControl || refused(step);
    return (
      playback.includes(step) && (
        <FailingButton
          variant={disabled ? "ghost" : "glass"}
          size="playback-skip"
          aria-label={step === "previous" ? words.previous : words.next}
          aria-describedby={describedBy(step)}
          disabled={disabled}
          failures={props.failed[step]}
          onClick={() => props.onSkip(step)}
        >
          {step === "previous" ? (
            <SkipBack aria-hidden="true" fill="currentColor" />
          ) : (
            <SkipForward aria-hidden="true" fill="currentColor" />
          )}
        </FailingButton>
      )
    );
  };
  const hasSkipButtons =
    playback.includes("previous") || playback.includes("next");
  return (
    <div
      className={`flex items-center px-4 @min-[480px]:justify-center @min-[480px]:gap-14 @min-[480px]:px-0 ${hasSkipButtons ? "justify-between" : "justify-center"}`}
    >
      {skip("previous")}
      <FailingButton
        variant="glass"
        size="playback-toggle"
        aria-label={
          props.isPlaying ? words.pause(props.name) : words.play(props.name)
        }
        aria-describedby={describedBy(toggleStep)}
        disabled={!props.canToggle}
        failures={props.failed.toggle}
        onClick={props.onToggle}
      >
        {props.isPlaying ? (
          <Pause aria-hidden="true" fill="currentColor" />
        ) : (
          <Play aria-hidden="true" fill="currentColor" />
        )}
      </FailingButton>
      {skip("next")}
      <span id={why} hidden>
        {words.notTakenNow(capability.state?.app?.name ?? props.name)}
      </span>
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
  const { language, words } = useWords(mediaWords);
  const state = capability.state;
  const playing = isPlaying(capability);
  const nothing = !state || state.on === false || state.activity === "idle";
  const canControl = !props.disabled && !nothing;
  const canToggle = !props.disabled && canPlayPause(capability);
  const page = useRef<HTMLDivElement>(null);
  const title = nothing ? null : (state?.media?.title ?? null);
  const about = nothing ? null : aboutWhatPlays(words, capability);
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

  const failed = useFailedPresses<"previous" | "next" | "toggle">(
    capability,
    onCommand,
  );

  // Space is a shortcut only while Playing is the visible page.
  const toggle = useRef<(() => void) | null>(null);
  toggle.current = canToggle
    ? () => {
        const asked = playing ? "paused" : "playing";
        failed.press(
          "toggle",
          { activity: asked },
          playing ? words.didntPause(props.name) : words.didntPlay(props.name),
          (observed) => observed?.activity === asked,
        );
      }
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
      lang={language}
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
          (at most max(180px, 100dvh − 560px)) down to 120 px, or to its
          full size where the column's width holds it under that. Below
          that the page scrolls, and the controls hold the page's 40 px of
          room under them (pb-10, which -mb-10 lays over the page's own), so
          they still end 40 px above the scroll area's edge. The column has
          no min-height: WebKit then stops shrinking the picture's row. */}
      <div
        style={{ "--artwork-shape": shape } as CSSProperties}
        className="-mb-10 grid max-h-[calc(100cqh-2.5rem)] w-full max-w-160 grid-cols-1 grid-rows-[minmax(var(--artwork-min),var(--artwork-fit))_auto] items-center gap-5 px-1 pt-2 [--artwork-fit:min(max(180px,calc(100dvh-560px)),calc((min(100cqw,40rem)-0.5rem)/var(--artwork-shape)))] [--artwork-min:min(120px,var(--artwork-fit))] @min-[880px]:landscape:mb-0 @min-[880px]:landscape:max-h-none @min-[880px]:landscape:max-w-none @min-[880px]:landscape:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @min-[880px]:landscape:grid-rows-none @min-[880px]:landscape:gap-14 @min-[880px]:landscape:pt-0"
      >
        {/* The bar is on the picture's middle line whatever is above or
            below it: the rows above and below the bar are as tall as each
            other, and the column is as tall as the picture. What plays
            sits above the bar, 36 px from it, the buttons below. */}
        <div className="flex min-w-0 flex-col pb-10 @min-[880px]:landscape:pb-0 @min-[880px]:landscape:grid @min-[880px]:landscape:grid-rows-[1fr_auto_1fr] @min-[880px]:landscape:self-stretch">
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
              capability={capability}
              isPlaying={playing}
              canControl={canControl}
              canToggle={canToggle}
              failed={failed.counts}
              onToggle={() => toggle.current?.()}
              onSkip={(step) =>
                failed.press(
                  step,
                  { playback: step },
                  step === "previous"
                    ? words.didntSkipBack(props.name)
                    : words.didntSkipForward(props.name),
                )
              }
            />
            <FailedPressAnnouncement said={failed.said} />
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
  return (
    <FailingButton
      variant="glass"
      size="round"
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      failures={props.failures}
      onClick={props.onClick}
    >
      {props.children}
    </FailingButton>
  );
}

type VolumeStep = "up" | "down";

// The volume's + over its −, one shape the size of the volume's level, for
// a player that can only step it. Holding either repeats it.
function VolumeSteps(props: {
  name: string;
  disabled: boolean;
  failed: Pick<
    ReturnType<typeof useFailedPresses<VolumeStep>>,
    "counts" | "press"
  >;
}) {
  const { words } = useWords(mediaWords);
  const onStep = (volumeStep: VolumeStep) =>
    props.failed.press(
      volumeStep,
      { volumeStep },
      volumeStep === "up"
        ? words.volumeNotUp(props.name)
        : words.volumeNotDown(props.name),
    );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const pointer = useRef<number | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pointer.current = null;
  };
  useEffect(() => stop, []);
  const holding = (step: VolumeStep) => ({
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
          onStep(step);
          again(300);
        }, wait);
      };
      again(400);
    },
    onPointerUp: endHold,
    onPointerLeave: endHold,
    onPointerCancel: endHold,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0 || !repeated.current) onStep(step);
    },
  });
  const endHold = (event: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current === event.pointerId) stop();
  };
  return (
    <div
      role="group"
      aria-label={words.volumeOf(props.name)}
      className="flex flex-col"
    >
      <FailingButton
        variant="glass"
        size="step"
        aria-label={words.volumeUp}
        disabled={props.disabled}
        failures={props.failed.counts.up}
        {...holding("up")}
      >
        <Plus aria-hidden="true" />
      </FailingButton>
      <FailingButton
        variant="glass"
        size="step"
        aria-label={words.volumeDown}
        disabled={props.disabled}
        failures={props.failed.counts.down}
        {...holding("down")}
      >
        <Minus aria-hidden="true" />
      </FailingButton>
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
  const { language, words } = useWords(mediaWords);
  const on = capability.state?.on === true;
  const { volume } = capability.features;
  const failed = useFailedPresses<"power" | VolumeStep>(capability, onCommand);
  return (
    <div lang={language} className="mt-4 flex flex-col items-center gap-5">
      {(capability.features.power || microphones) && (
        <div className="flex gap-5">
          {capability.features.power && (
            <Toggle
              label={on ? words.turnOff(props.name) : words.turnOn(props.name)}
              pressed={on}
              disabled={props.disabled}
              failures={failed.counts.power}
              onClick={() =>
                failed.press(
                  "power",
                  { on: !on },
                  on
                    ? words.didntTurnOff(props.name)
                    : words.didntTurnOn(props.name),
                  (observed) => observed?.on === !on,
                )
              }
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
        failed={failed}
      />
      <FailedPressAnnouncement said={failed.said} />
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
  const { words } = useWords(mediaWords);
  const { muted } = props;
  // What the speaker last reported, for a failure that answers later.
  const reported = useRef(muted);
  useEffect(() => {
    reported.current = muted;
  }, [muted]);
  const [announcement, setAnnouncement] = useState<{
    count: number;
    words: string;
  }>();
  return (
    <>
      <Toggle
        label={words.muteMicrophones(props.name)}
        pressed={muted}
        disabled={props.disabled}
        failures={announcement?.count}
        onClick={() => {
          const requested = !muted;
          props.onMute(requested, () => {
            if (reported.current === requested) return;
            setAnnouncement((before) => ({
              count: (before?.count ?? 0) + 1,
              words: requested
                ? words.microphonesNotMuted(props.name)
                : words.microphonesNotUnmuted(props.name),
            }));
          });
        }}
      >
        {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </Toggle>
      <FailedPressAnnouncement said={announcement} />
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
  const { language, words } = useWords(mediaWords);
  const muted = capability.state?.muted === true;
  const failed = useFailedPresses<"mute" | "volume" | VolumeStep>(
    capability,
    onCommand,
  );
  return (
    <div lang={language} className="mt-4 flex flex-col items-center gap-5">
      {(capability.features.mute || microphones) && (
        <div className="flex gap-5">
          {capability.features.mute && (
            <Toggle
              label={words.mute(props.name)}
              pressed={muted}
              disabled={props.disabled}
              failures={failed.counts.mute}
              onClick={() =>
                failed.press(
                  "mute",
                  { muted: !muted },
                  muted
                    ? words.wasntUnmuted(props.name)
                    : words.wasntMuted(props.name),
                  (observed) => observed?.muted === !muted,
                )
              }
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
            label={words.volumeOf(props.name)}
            level={capability.state?.volume ?? 0}
            fill="#ffffff"
            valueText={words.level}
            disabled={props.disabled || capability.features.volume === null}
            failures={failed.counts.volume}
            onLevel={(volume) =>
              failed.press(
                "volume",
                { volume },
                words.volumeNotChanged(props.name),
                (observed) => observed?.volume === volume,
              )
            }
          />
        </div>
      ) : (
        <VolumeSteps
          name={props.name}
          disabled={props.disabled}
          failed={failed}
        />
      )}
      <FailedPressAnnouncement said={failed.said} />
    </div>
  );
}
