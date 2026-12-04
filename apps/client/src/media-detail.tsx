import type { DeviceInfo, Language, MediaPlayback } from "@meetsanctum/app-sdk";
import { LevelSlider, useWords } from "@meetsanctum/ui-sdk";
import {
  createLucideIcon,
  Minus,
  Pause,
  Play,
  Plus,
  Power,
  PowerOff,
  SkipBack,
  SkipForward,
  LoaderCircle,
  Speaker,
  Square,
  Volume1,
  Volume2,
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
// Playing, what it plays with what people do most, pause, skip and the
// volume, or each player's while several share what it plays; and for a
// player with power, its Remote, with its power alone.
// Off or with nothing to play, Playing keeps its layout, dimmed and empty,
// so it shows what it will hold. Its words are media-words.*.ts'.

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

/** A player that shares what plays with others, as a row of their list. */
export type PlayerTogether = {
  /** Its tile's key, which tells the rows apart. */
  key: string;
  name: string;
  capability: Media;
  disabled: boolean;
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
// larger, on a wide one. Each is its icon alone, with no circle around it.
// A skip the app playing doesn't take now leaves its place empty. Play or
// pause it doesn't take is dimmed in its place, and a screen reader hears
// why with it.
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
  // Not taken because of the app playing, not because nothing plays.
  const refused = (step: MediaPlayback) =>
    props.canControl && refusedNow(capability, step);
  const toggleStep = props.isPlaying ? "pause" : "play";
  const skip = (step: "previous" | "next") =>
    playback.includes(step) &&
    !refused(step) && (
      <FailingButton
        variant="bare"
        size="playback-skip"
        aria-label={step === "previous" ? words.previous : words.next}
        disabled={!props.canControl}
        failures={props.failed[step]}
        onClick={() => props.onSkip(step)}
      >
        {step === "previous" ? (
          <SkipBack aria-hidden="true" fill="currentColor" />
        ) : (
          <SkipForward aria-hidden="true" fill="currentColor" />
        )}
      </FailingButton>
    );
  return (
    <div className="flex items-center px-4 @min-[480px]:gap-14 @min-[480px]:px-0">
      <div className="flex min-w-0 flex-1 @min-[480px]:justify-end">
        {skip("previous")}
      </div>
      <FailingButton
        variant="bare"
        size="playback-toggle"
        aria-label={
          props.isPlaying ? words.pause(props.name) : words.play(props.name)
        }
        aria-describedby={refused(toggleStep) ? why : undefined}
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
      <div className="flex min-w-0 flex-1 justify-end @min-[480px]:justify-start">
        {skip("next")}
      </div>
      <span id={why} hidden>
        {words.notTakenNow(capability.state?.app?.name ?? props.name)}
      </span>
    </div>
  );
}

type VolumeStep = "up" | "down";
type VolumePress = "volume" | VolumeStep;

// The volume under the buttons, no wider than previous to next: a bar
// between a quiet and a loud speaker, which only mark its ends, or where
// the player only steps it, − Volume + held together in the middle. It is
// dimmed in its place while the player is off or offline, or where it has
// no volume to change, but not while it plays nothing.
function Volume(props: {
  name: string;
  capability: Media;
  disabled: boolean;
  failed: Pick<
    ReturnType<typeof useFailedPresses<VolumePress>>,
    "counts" | "press"
  >;
}) {
  const { words } = useWords(mediaWords);
  const { capability, failed } = props;
  const { volume } = capability.features;
  const disabled =
    props.disabled || capability.state?.on === false || volume === null;
  if (volume === "steps") {
    return (
      <VolumeSteps name={props.name} disabled={disabled} failed={failed} />
    );
  }
  // A bar moves from where the volume is, so it waits for the player to
  // say it: one that hasn't yet would start from nothing.
  const level = capability.state?.volume;
  const isBarDisabled = disabled || level === undefined;
  return (
    <div
      className={`grid grid-cols-[20px_minmax(0,1fr)_20px] items-center gap-2 text-white/50 ${isBarDisabled ? "opacity-50" : ""}`}
    >
      <Volume1 aria-hidden="true" className="size-5" />
      <LevelSlider
        shape="bar"
        label={words.volumeOf(props.name)}
        level={level ?? 0}
        fill="var(--white)"
        valueText={words.level}
        disabled={isBarDisabled}
        failures={failed.counts.volume}
        onLevel={(level) =>
          failed.press(
            "volume",
            { volume: level },
            words.volumeNotChanged(props.name),
            (observed) => observed?.volume === level,
          )
        }
      />
      <Volume2 aria-hidden="true" className="size-5" />
    </div>
  );
}

// A volume's − and + either side of its name, for a player that can only
// step it. Holding either repeats it.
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
      className="flex h-11 items-center justify-center gap-3.5"
    >
      <FailingButton
        variant="bare"
        size="playback-step"
        aria-label={words.volumeDown}
        disabled={props.disabled}
        failures={props.failed.counts.down}
        {...holding("down")}
      >
        <Minus aria-hidden="true" />
      </FailingButton>
      <span
        aria-hidden="true"
        className={`text-[15px] leading-5 text-white/64 ${props.disabled ? "opacity-50" : ""}`}
      >
        {words.volume}
      </span>
      <FailingButton
        variant="bare"
        size="playback-step"
        aria-label={words.volumeUp}
        disabled={props.disabled}
        failures={props.failed.counts.up}
        {...holding("up")}
      >
        <Plus aria-hidden="true" />
      </FailingButton>
    </div>
  );
}

// One player of those sharing a stream: a fully rounded row that is its
// volume, filled as far as the volume goes, with its name over the fill and
// Stop inside at its end, which a drag passes under to reach the full
// volume. Stop takes that player alone out of the stream while the others
// play on; a HomePod takes some seconds to go, so the row dims and Stop
// turns to a spinner at once, and stays so until the player leaves the
// list, a failure shows, or two minutes pass. A player that only steps its
// volume has − and + in its row in place of the fill; one that can't leave
// alone has no Stop, and Pause stops them all.
function PlayerRow(props: { player: PlayerTogether }) {
  const { words } = useWords(mediaWords);
  const { player } = props;
  const { capability, name } = player;
  const failed = useFailedPresses<VolumePress | "leave">(
    capability,
    player.onCommand,
  );
  const level = capability.state?.volume;
  const { volume, leave } = capability.features;
  const [leaving, setLeaving] = useState(false);
  const leaveFailures = failed.counts.leave ?? 0;
  useEffect(() => setLeaving(false), [leaveFailures]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), 120_000);
    return () => clearTimeout(timer);
  }, [leaving]);
  const disabled = player.disabled || leaving;
  const label = (
    <>
      <Speaker aria-hidden="true" className="size-4.5 shrink-0" />
      <span className="truncate text-[15px] leading-5">{name}</span>
    </>
  );
  const step = (volumeStep: VolumeStep) =>
    failed.press(
      volumeStep,
      { volumeStep },
      volumeStep === "up" ? words.volumeNotUp(name) : words.volumeNotDown(name),
    );
  const stop = leave && (
    <FailingButton
      variant="bare"
      size="playback-step"
      aria-label={leaving ? words.stopping(name) : words.stopAlone(name)}
      disabled={player.disabled || leaving}
      failures={failed.counts.leave}
      onClick={() => {
        setLeaving(true);
        failed.press("leave", { leave: true }, words.didntStop(name));
      }}
    >
      {leaving ? (
        <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
      ) : (
        <Square aria-hidden="true" fill="currentColor" />
      )}
    </FailingButton>
  );
  return (
    <li>
      {volume === "level" ? (
        <LevelSlider
          shape="row"
          label={words.volumeOf(name)}
          level={level ?? 0}
          fill="rgb(255 255 255 / 24%)"
          valueText={words.level}
          disabled={disabled || level === undefined}
          failures={failed.counts.volume}
          onLevel={(level) =>
            failed.press(
              "volume",
              { volume: level },
              words.volumeNotChanged(name),
              (observed) => observed?.volume === level,
            )
          }
          end={stop}
        >
          {label}
        </LevelSlider>
      ) : (
        <div
          role="group"
          aria-label={words.volumeOf(name)}
          className={`flex h-12 min-w-0 items-center gap-3 rounded-full bg-white/10 ps-4 pe-1.5 pointer-coarse:h-14 ${disabled ? "opacity-50" : ""}`}
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            {label}
          </span>
          {volume === "steps" && (
            <>
              <FailingButton
                variant="bare"
                size="playback-step"
                aria-label={words.volumeDown}
                disabled={disabled}
                failures={failed.counts.down}
                onClick={() => step("down")}
              >
                <Minus aria-hidden="true" />
              </FailingButton>
              <FailingButton
                variant="bare"
                size="playback-step"
                aria-label={words.volumeUp}
                disabled={disabled}
                failures={failed.counts.up}
                onClick={() => step("up")}
              >
                <Plus aria-hidden="true" />
              </FailingButton>
            </>
          )}
          {stop}
        </div>
      )}
      <FailedPressAnnouncement said={failed.said} />
      <span role="status" className="sr-only">
        {leaving ? words.stopping(name) : ""}
      </span>
    </li>
  );
}

// The players sharing a stream, in place of the single volume: this page's
// player first, then the others by name.
function PlayersTogether(props: { players: readonly PlayerTogether[] }) {
  const { words } = useWords(mediaWords);
  return (
    <ul
      aria-label={words.playingTogether}
      className="m-0 flex list-none flex-col gap-2 p-0"
    >
      {props.players.map((player) => (
        <PlayerRow key={player.key} player={player} />
      ))}
    </ul>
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
    /**
     * The players it shares what plays with, itself first, while there are
     * two or more: their list takes the single volume's place.
     */
    together?: readonly PlayerTogether[];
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

  const failed = useFailedPresses<"previous" | "next" | "toggle" | VolumePress>(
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
          (at most max(180px, 100dvh − 620px)) down to 120 px, or to its
          full size where the column's width holds it under that. Below
          that the page scrolls, and the controls hold the page's 40 px of
          room under them (pb-10, which -mb-10 lays over the page's own), so
          they still end 40 px above the scroll area's edge. The column has
          no min-height: WebKit then stops shrinking the picture's row. */}
      <div
        style={{ "--artwork-shape": shape } as CSSProperties}
        className="-mb-10 grid max-h-[calc(100cqh-2.5rem)] w-full max-w-160 grid-cols-1 grid-rows-[minmax(var(--artwork-min),var(--artwork-fit))_auto] items-center gap-5 px-1 pt-2 [--artwork-fit:min(max(180px,calc(100dvh-620px)),calc((min(100cqw,40rem)-0.5rem)/var(--artwork-shape)))] [--artwork-min:min(120px,var(--artwork-fit))] @min-[880px]:landscape:mb-0 @min-[880px]:landscape:max-h-none @min-[880px]:landscape:max-w-none @min-[880px]:landscape:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @min-[880px]:landscape:grid-rows-none @min-[880px]:landscape:gap-14 @min-[880px]:landscape:pt-0"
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
            {/* As wide as previous to next on a wide page: 336 px. */}
            <div className="mt-4.5 px-4 @min-[480px]:mx-auto @min-[480px]:max-w-84 @min-[480px]:px-0">
              {props.together && props.together.length > 1 ? (
                <PlayersTogether players={props.together} />
              ) : (
                <Volume
                  name={props.name}
                  capability={capability}
                  disabled={props.disabled}
                  failed={failed}
                />
              )}
            </div>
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

/**
 * Remote, the page of a player with power: its power alone, in the middle,
 * a glass circle with no words, since a button alone on a page needs its
 * shape to read as one. Its icon shows whether the player is on.
 */
export function MediaRemote(props: Props) {
  const { capability, onCommand } = props;
  const { language, words } = useWords(mediaWords);
  const on = capability.state?.on === true;
  const failed = useFailedPresses<"power">(capability, onCommand);
  return (
    <div lang={language} className="flex flex-col items-center">
      <FailingButton
        variant="glass"
        size="round-lg"
        aria-label={on ? words.turnOff(props.name) : words.turnOn(props.name)}
        disabled={props.disabled}
        failures={failed.counts.power}
        onClick={() =>
          failed.press(
            "power",
            { on: !on },
            on ? words.didntTurnOff(props.name) : words.didntTurnOn(props.name),
            (observed) => observed?.on === !on,
          )
        }
      >
        {on ? <Power aria-hidden="true" /> : <PowerOff aria-hidden="true" />}
      </FailingButton>
      <FailedPressAnnouncement said={failed.said} />
    </div>
  );
}
