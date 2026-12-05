import type { DeviceInfo, Language, MediaPlayback } from "@meetsanctum/app-sdk";
import {
  LevelSlider,
  useSwipePageSelected,
  useWords,
} from "@meetsanctum/ui-sdk";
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
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { canPlayPause, isPlaying, refusedNow, type Media } from "./media";
import {
  FailedPressAnnouncement,
  FailingButton,
  useFailedPresses,
  type SendCommand,
} from "./media-presses";
import { Timeline } from "./media-timeline";
import { Volume, type VolumePress, type VolumeStep } from "./media-volume";
import { mediaWords } from "./media-words";
import type { VeilTint } from "./veil";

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
// leaves it (`--artwork-room`), or edge to edge (`bleed`) with square
// corners. The placeholder is in colour if artwork is missing and grey
// while it loads or nothing plays.
function Artwork(props: {
  shape: number;
  bleed?: boolean;
  nothing: boolean;
  isMissing: boolean;
  url: string | null;
  onShape: (url: string, ratio: number) => void;
  onError: (url: string) => void;
}) {
  const picture = props.nothing ? null : props.url;
  const frame = {
    style: { aspectRatio: props.shape } as CSSProperties,
    className: props.bleed
      ? "w-full"
      : "w-[min(100%,calc(var(--artwork-room)*var(--artwork-shape)))] rounded-xl",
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
    <div className="flex flex-col gap-0.5 text-center @min-[480px]:gap-1 min-[720px]:landscape:text-start">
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
// player first, then the others by name. The controls above them stay put
// once the page scrolls them far enough, and the rows go on under them:
// they fade out over 40 px below the controls' lower edge, as the page does
// at its own edges (`--under`, how far the list's top has gone under it),
// and are cut off at the edge itself, so a row out of sight there never
// takes a press meant for the controls; under Reduce effects, which draws
// no mask, they are cut off just below it. A row that takes focus scrolls
// clear of the controls (`--stuck`, their height, with the page's 40 px
// above them).
function PlayersTogether(props: {
  players: readonly PlayerTogether[];
  under: RefObject<HTMLDivElement | null>;
}) {
  const { words } = useWords(mediaWords);
  const list = useRef<HTMLUListElement>(null);
  useFadeUnder(props.under, list);
  return (
    <ul
      ref={list}
      aria-label={words.playingTogether}
      className="pointer-events-auto m-0 flex list-none flex-col gap-2 p-0 [clip-path:inset(max(0px,var(--under,-40px))_0_0_0)] [mask-image:linear-gradient(to_bottom,transparent_var(--under,-40px),black_calc(var(--under,-40px)+40px))] reduce-effects:[mask-image:none] reduce-effects:[clip-path:inset(max(0px,calc(var(--under,-40px)+8px))_0_0_0)] [&_*]:scroll-mt-[calc(var(--stuck,0px)+3.5rem)]"
    >
      {props.players.map((player) => (
        <PlayerRow key={player.key} player={player} />
      ))}
    </ul>
  );
}

// Keeps `--under` on the list as the page scrolls or the controls change
// size: read once a frame while it scrolls, and never while the page is
// still.
function useFadeUnder(
  controls: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const above = controls.current;
    const below = list.current;
    const scroller = below?.closest("[data-slot=scroll-area-viewport]");
    if (!above || !below) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const under =
        above.getBoundingClientRect().bottom -
        below.getBoundingClientRect().top;
      below.style.setProperty("--under", `${Math.round(under)}px`);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    scroller?.addEventListener("scroll", later, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    observer?.observe(above);
    observer?.observe(below);
    return () => {
      scroller?.removeEventListener("scroll", later);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [controls, list]);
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
    /**
     * The colour the overlay's glass takes from what plays, which the veil
     * under the controls takes too where they lie over the picture.
     */
    veil?: VeilTint | null;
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

  const together =
    props.together && props.together.length > 1 ? props.together : null;
  const layout = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  useStuck(controls, layout);
  // Upright or narrow, the picture lies in the overlay's backdrop, edge to
  // edge behind its header, while this page is the one on show.
  const isShown = useSwipePageSelected();
  const [backdrop, setBackdrop] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setBackdrop(
      page.current
        ?.closest(".veil-glass")
        ?.querySelector(":scope > [data-slot=overlay-backdrop]") ?? null,
    );
  }, []);
  const heading = (title || about) && <Heading title={title} about={about} />;
  const timeline = (
    <Timeline
      capability={capability}
      canControl={canControl}
      failures={props.failures}
      name={props.name}
      onCommand={onCommand}
    />
  );
  const transport = (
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
  );
  const artwork = (bleed: boolean) => (
    <Artwork
      key={props.artwork}
      bleed={bleed}
      shape={shape}
      nothing={nothing}
      isMissing={props.isArtworkMissing}
      url={props.artwork}
      onShape={onShape}
      onError={props.onArtworkError}
    />
  );

  return (
    <div
      ref={page}
      lang={language}
      style={
        {
          "--artwork-shape": shape,
          "--veil": veilBackground(props.veil ?? null),
        } as CSSProperties
      }
      className="@container flex w-[min(86vw,1400px)] max-w-full flex-col items-center"
    >
      {backdrop &&
        isShown &&
        createPortal(
          <div
            style={{ "--artwork-shape": shape } as CSSProperties}
            className="relative min-[720px]:landscape:hidden"
          >
            {artwork(true)}
            {/* The header's words and buttons stay clear on any picture. */}
            <div className="absolute inset-x-0 top-0 h-[calc(var(--overlay-header,4rem)+3rem)] bg-linear-to-b from-black/40 to-transparent" />
          </div>,
          backdrop,
        )}
      {/* Side by side on a screen wider than tall and at least 720 px
          wide: the page spans 86% of it, up to 1400 px, the controls on 60%
          and the picture on 40%. Both columns are sized by the screen alone,
          so the bar keeps one length and one place whatever plays, and the
          picture stays where it is, in the middle of its column, however
          far the page scrolls. `--art-top` is how far the picture's top is
          below the page's: its column is the scroll area's height less the
          page's 40 px at either end, and the picture as tall as that column
          allows (`--wide-room`) and its width, 40% of the page less the
          gap, holds.
          Otherwise the picture lies edge to edge at the top, behind the
          header, and stays there (`--art`, its height), and the controls,
          no wider than 640 px, lie on a veil over its lower part: they rest
          where 120 px of the picture's foot is under the veil's feathered
          edge, or 40% of it on a short one, and higher where the screen
          would otherwise cut them or the first two players' rows off
          (`--rest`, below the page's top). They go up with the page until
          40% of the picture shows above the veil, or less where two rows
          wouldn't fit under them (`--stick`, from the scroll area's top),
          and the players' rows scroll on under them.
          `--overlay-header` is the header's height and `--stuck` the
          controls' with their veil's edge. */}
      <div
        ref={layout}
        className={`grid w-full max-w-160 grid-cols-1 [--art-top:max(0px,calc((100cqh-5rem-min(var(--wide-room),calc((100cqw-3.5rem)*0.4/var(--artwork-shape))))/2))] [--art:calc(100vw/var(--artwork-shape))] [--stick:max(0px,min(calc(var(--art)*0.4-var(--overlay-header,0px)),calc(2.5rem+var(--rest)),calc(100cqh-var(--stuck,0px)-10rem)))] [--wide-room:max(120px,calc(100dvh-280px))] min-[720px]:landscape:max-w-none min-[720px]:landscape:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] min-[720px]:landscape:gap-14 ${together ? "[--rest:max(0px,min(calc(max(var(--art)-7.5rem,var(--art)*0.6)-var(--overlay-header,0px)-2.5rem),calc(100cqh-13rem-var(--stuck,0px))))]" : "[--rest:max(0px,min(calc(max(var(--art)-7.5rem,var(--art)*0.6)-var(--overlay-header,0px)-2.5rem),calc(100cqh-5rem-var(--stuck,0px))))]"}`}
      >
        <div
          className={
            together
              ? "flex min-h-[calc(100cqh-5rem)] min-w-0 flex-col [overflow-y:clip] min-[720px]:landscape:block min-[720px]:landscape:min-h-0 min-[720px]:landscape:self-start min-[720px]:landscape:pt-(--art-top)"
              : "flex min-h-[calc(100cqh-5rem)] min-w-0 flex-col [overflow-y:clip] min-[720px]:landscape:grid min-[720px]:landscape:min-h-0 min-[720px]:landscape:grid-rows-[1fr_auto_1fr] min-[720px]:landscape:self-stretch"
          }
        >
          <div
            aria-hidden="true"
            className="h-(--rest) shrink-0 min-[720px]:landscape:hidden"
          />
          {/* The veil spans the screen from its feathered edge, 64 px above
              what plays, past the picture's foot however high the controls
              are, and fades into the glass there; under Reduce effects,
              which draws no mask, its top edge is plain, 32 px above, and
              its foot meets glass of its own look. Side by side
              there is none: with players' rows, the controls stay at the
              page's top once they reach it; with the single volume, the
              bar is on the picture's middle line whatever is above or
              below it, the rows above and below the bar as tall as each
              other and the column as tall as the picture. */}
          <div
            ref={controls}
            className={`sticky top-(--stick) shrink-0 pt-16 before:pointer-events-none before:absolute before:top-0 before:left-[calc(50%-50vw)] before:-z-10 before:h-[calc(var(--art)*0.6+8rem)] before:w-screen before:[background:var(--veil)] before:[mask-image:linear-gradient(to_bottom,transparent,black_4rem,black_calc(100%-4rem),transparent)] reduce-effects:before:top-8 reduce-effects:before:[mask-image:none] min-[720px]:landscape:pt-0 min-[720px]:landscape:before:hidden ${together ? "min-[720px]:landscape:top-10 min-[720px]:landscape:z-10" : "min-[720px]:landscape:contents"}`}
          >
            {heading && (
              <div
                className={`pb-5 @min-[480px]:pb-7 min-[720px]:landscape:pb-9 ${together ? "" : "min-[720px]:landscape:self-end"}`}
              >
                {heading}
              </div>
            )}
            <div
              className={together ? "" : "min-[720px]:landscape:row-start-2"}
            >
              {timeline}
            </div>
            {/* Below the bar's clock: 4 px, its 16 px line and 20 px; on a
                wide page 8 px, its 20 px line and 24 px. */}
            <div
              className={`mt-10 @min-[480px]:mt-13 ${together ? "" : "min-[720px]:landscape:row-start-3 min-[720px]:landscape:self-start"}`}
            >
              {transport}
              {/* As wide as previous to next on a wide page: 336 px. */}
              {!together && (
                <div className="mt-4.5 px-4 @min-[480px]:mx-auto @min-[480px]:max-w-84 @min-[480px]:px-0">
                  <Volume
                    name={props.name}
                    capability={capability}
                    disabled={props.disabled}
                    failed={failed}
                  />
                </div>
              )}
            </div>
          </div>
          {/* Over the veil, which the controls bring down with them; only
              the rows themselves take presses, so what is cut off under the
              controls leaves them to the controls. */}
          {together && (
            <div className="pointer-events-none relative z-1 mt-4.5 px-4 @min-[480px]:mx-auto @min-[480px]:w-full @min-[480px]:max-w-84 @min-[480px]:px-0">
              <PlayersTogether players={together} under={controls} />
            </div>
          )}
          <FailedPressAnnouncement said={failed.said} />
        </div>
        {/* Side by side, the picture as tall as the screen less the page's
            header and tabs, in a column as tall as the scroll area less the
            page's 40 px at either end that stays put while the page
            scrolls. */}
        <div className="hidden place-items-center min-[720px]:landscape:sticky min-[720px]:landscape:top-10 min-[720px]:landscape:grid min-[720px]:landscape:h-[calc(100cqh-5rem)] min-[720px]:landscape:self-start min-[720px]:landscape:[--artwork-room:var(--wide-room)]">
          {artwork(false)}
        </div>
      </div>
    </div>
  );
}

// The veil's look under the controls over the picture: the overlay's glass
// with what plays's colour on it as the glass draws it under Reduce
// effects, solid, so the picture doesn't show through: the field at 70% on
// Carbon, or a colour at 45%.
function veilBackground(tint: VeilTint | null): string {
  if (tint?.kind === "field") {
    const carbon = "color-mix(in oklab, var(--carbon) 30%, transparent)";
    return `linear-gradient(${carbon}, ${carbon}), url("${tint.value}") center / 100% 100% no-repeat, var(--carbon)`;
  }
  if (tint?.kind === "colour") {
    return `color-mix(in oklab, ${tint.value} 45%, var(--carbon))`;
  }
  return "var(--carbon)";
}

// Keeps `--stuck`, the controls' height with their veil's edge, on the
// layout as they change size, never while they stay as they are.
function useStuck(
  controls: RefObject<HTMLElement | null>,
  layout: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const above = controls.current;
    const around = layout.current;
    if (!above || !around) return;
    const measure = () =>
      around.style.setProperty("--stuck", `${above.offsetHeight}px`);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(above);
    return () => observer.disconnect();
  }, [controls, layout]);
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
