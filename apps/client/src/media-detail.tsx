import type { DeviceInfo, Language, MediaPlayback } from "@meetsanctum/app-sdk";
import { useSwipePageSelected, useWords } from "@meetsanctum/ui-sdk";
import {
  createLucideIcon,
  Pause,
  Play,
  Power,
  PowerOff,
  SkipBack,
  SkipForward,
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
import { Volume, type VolumePress } from "./media-volume";
import { mediaWords } from "./media-words";
import { useMedia } from "./sidebar-state";

type Words = (typeof mediaWords)[Language];

// A media player's pages in its detail, on the veil's glass with no card:
// Playing, what it plays with what people do most, pause, skip and its
// volume; and for a player with power, its Remote, with its power alone.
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
export const missingArtwork =
  "linear-gradient(180deg, rgb(24 8 40 / 60%) 0%, rgb(24 8 40 / 0%) 100%), linear-gradient(90deg, hsl(268 55% 55%) 0%, hsl(308 55% 55%) 100%)";
export const missingArtworkTint = "oklch(0.52 0.18 322)";

// The picture of what plays, in its own shape: a card as wide as its
// column and no taller than the room Playing leaves it (`--artwork-room`);
// small and square beside the title (`row`); or edge to edge behind the
// header (`bleed`), with square corners and its foot fading into the veil
// (`playing-picture`). The placeholder is in colour if artwork is missing
// and grey while it loads or nothing plays.
function Artwork(props: {
  shape: number;
  look: "bleed" | "card" | "row";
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
      props.look === "bleed"
        ? "playing-picture w-full"
        : props.look === "row"
          ? "w-full rounded-lg"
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

// What plays, by its title over what it is from, larger on a wide page,
// each in full, however many lines that takes. Centred over the bar when
// stacked, like the picture and buttons around it; side by side, or beside
// a small picture, it starts where the bar does.
function Heading(props: {
  title: string | null;
  about: string | null;
  start: boolean;
}) {
  return (
    <div
      className={`flex flex-col gap-0.5 @min-[480px]:gap-1 ${props.start ? "text-start" : "text-center"}`}
    >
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

// Where Playing puts the picture while what plays and its controls are
// stacked, chosen by the room the controls leave it: behind the header,
// edge to edge; inset, a card above the controls; or in a row, small,
// beside the title.
type Placement = "behind" | "inset" | "row";

// Playing's room at either end of its scroll area: the page's 24 px and its
// content's 16, which the scroll area's edge fades cover.
const pageEnd = 40;
// The room between an inset picture and the title below it.
const insetGap = 24;
// The smallest an inset picture may be on either side.
const leastInset = 160;
// Behind the header, the picture's top 70% should stay clear of the
// controls: so the room above them is at least 70% of the screen's width.
const behindShare = 0.7;

/** Where the picture goes, from what Playing measures of its room. */
export function placementOf(room: {
  /** The scroll area's height, under the header and above the tabs. */
  height: number;
  /** The header's height, above the scroll area. */
  header: number;
  /** The overlay's width, which a picture behind the header spans. */
  width: number;
  /** The width of the page's column, which an inset picture may take. */
  pageWidth: number;
  /** What plays and its controls stacked, with the room under the title. */
  controls: number;
  /** The picture's width over its height. */
  shape: number;
}): Placement {
  const above = room.header + room.height - pageEnd - room.controls;
  if (above >= behindShare * room.width) return "behind";
  const tall = room.height - 2 * pageEnd - room.controls - insetGap;
  const fits = Math.min(tall, room.pageWidth / room.shape);
  return fits >= leastInset && fits * room.shape >= leastInset
    ? "inset"
    : "row";
}

// Measures Playing's room, at most once a frame and only as it changes
// size, and says where the picture goes. It keeps `--controls`, what the
// stacked controls take, on the page, so an inset picture can size itself
// to what is left. Until the page can measure, as before it is laid out,
// the picture lies behind the header.
function usePlacement(
  page: RefObject<HTMLElement | null>,
  heading: RefObject<HTMLElement | null>,
  rest: RefObject<HTMLElement | null>,
  backdrop: Element | null,
  shape: number,
  isSideBySide: boolean,
): Placement {
  const [placement, setPlacement] = useState<Placement>("behind");
  useLayoutEffect(() => {
    const element = page.current;
    const title = heading.current;
    const controls = rest.current;
    const scroller = element?.closest("[data-slot=scroll-area-viewport]");
    if (
      isSideBySide ||
      !element ||
      !title ||
      !controls ||
      !backdrop ||
      !(scroller instanceof HTMLElement)
    )
      return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const stacked = title.offsetHeight + controls.offsetHeight;
      element.style.setProperty("--controls", `${stacked}px`);
      if (scroller.clientHeight === 0) return;
      setPlacement(
        placementOf({
          height: scroller.clientHeight,
          header:
            scroller.getBoundingClientRect().top -
            backdrop.getBoundingClientRect().top,
          width: backdrop.clientWidth,
          pageWidth: controls.clientWidth,
          controls: stacked,
          shape,
        }),
      );
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    for (const each of [scroller, element, title, controls]) {
      observer?.observe(each);
    }
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [page, heading, rest, backdrop, shape, isSideBySide, placement]);
  return placement;
}

// Side by side: a screen wider than tall and at least 720 px wide.
const sideBySideQuery = "(min-width: 720px) and (orientation: landscape)";

/**
 * Playing: what plays and its controls, one layout for every player and
 * whatever it plays: a song, a show, a film or nothing. It never needs a
 * scroll to reach the volume where the screen has room for it.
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
  // square or a film's or a show's screen. Playing sizes the picture's room
  // by it, so it holds the picture rather than the picture holding it.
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

  // Behind the header, the picture lies in the overlay's backdrop while
  // this page is the one on show.
  const isShown = useSwipePageSelected();
  const [backdrop, setBackdrop] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setBackdrop(
      page.current
        ?.closest(".veil-glass")
        ?.querySelector(":scope > [data-slot=overlay-backdrop]") ?? null,
    );
  }, []);
  const isSideBySide = useMedia(sideBySideQuery, false);
  const headingBox = useRef<HTMLDivElement>(null);
  const rest = useRef<HTMLDivElement>(null);
  // Outside an overlay, with no backdrop to lie in, the picture is inset.
  const measured = usePlacement(
    page,
    headingBox,
    rest,
    backdrop,
    shape,
    isSideBySide,
  );
  const placement = backdrop ? measured : "inset";

  const heading = (title || about) && (
    <Heading
      title={title}
      about={about}
      start={isSideBySide || placement === "row"}
    />
  );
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
  // As wide as previous to next on a wide page: 336 px.
  const volume = (
    <div className="mt-4.5 px-4 @min-[480px]:mx-auto @min-[480px]:max-w-84 @min-[480px]:px-0">
      <Volume
        name={props.name}
        capability={capability}
        disabled={props.disabled}
        failed={failed}
      />
    </div>
  );
  const artwork = (look: "bleed" | "card" | "row") => (
    <Artwork
      key={props.artwork}
      look={look}
      shape={look === "row" ? 1 : shape}
      nothing={nothing}
      isMissing={props.isArtworkMissing}
      url={props.artwork}
      onShape={onShape}
      onError={props.onArtworkError}
    />
  );
  // Below the bar's clock: 4 px, its 16 px line and 20 px; on a wide page
  // 8 px, its 20 px line and 24 px.
  const controls = (
    <>
      {timeline}
      <div className="mt-10 @min-[480px]:mt-13">
        {transport}
        {volume}
      </div>
    </>
  );

  return (
    <div
      ref={page}
      lang={language}
      style={{ "--artwork-shape": shape } as CSSProperties}
      className="@container flex w-[min(86vw,1400px)] max-w-full flex-col items-center"
    >
      {isSideBySide ? (
        // Side by side, the page spans 86% of the screen, up to 1400 px,
        // the controls on 60% and the picture on 40%. Both columns are
        // sized by the screen alone, so the bar keeps one length and one
        // place whatever plays: on the picture's middle line, the rows
        // above and below it as tall as each other. The picture is as tall
        // as the screen less the page's header and tabs, in a column as
        // tall as the scroll area less the page's 40 px at either end,
        // which stays put while the page scrolls.
        <div className="grid w-full grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-14 [--wide-room:max(120px,calc(100dvh-280px))]">
          <div className="grid min-w-0 grid-rows-[1fr_auto_1fr] self-stretch">
            {heading && <div className="self-end pb-9">{heading}</div>}
            <div className="row-start-2">{timeline}</div>
            <div className="row-start-3 mt-13 self-start">
              {transport}
              {volume}
            </div>
          </div>
          <div className="sticky top-10 grid h-[calc(100cqh-5rem)] place-items-center self-start [--artwork-room:var(--wide-room)]">
            {artwork("card")}
          </div>
        </div>
      ) : (
        // Stacked: what plays and its controls at the page's foot, or in
        // its middle with the picture beside the title, and the picture in
        // the room above them. Only where they don't fit at all, as with
        // the largest text on a small screen, does the page scroll.
        <div className="flex min-h-[calc(100cqh-5rem)] w-full max-w-160 flex-col">
          {placement === "inset" ? (
            <div className="flex min-h-0 flex-1 items-center justify-center pb-6 [--artwork-room:calc(100cqh-5rem-var(--controls,0px)-1.5rem)]">
              {artwork("card")}
            </div>
          ) : (
            <div aria-hidden="true" className="flex-1" />
          )}
          {placement === "row" ? (
            <div className="relative flex items-center gap-4 pb-7">
              <div className="w-[clamp(72px,calc(100cqh-5rem-var(--controls,0px)),112px)] shrink-0">
                {artwork("row")}
              </div>
              <div className="min-w-0 flex-1">{heading}</div>
              {/* What the title would take stacked, out of sight, so the
                  room is judged as it would be without the row. */}
              <div
                aria-hidden="true"
                inert
                className="invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
              >
                <div ref={headingBox} className="pb-5 @min-[480px]:pb-7">
                  {heading}
                </div>
              </div>
            </div>
          ) : (
            <div ref={headingBox} className="pb-5 @min-[480px]:pb-7">
              {heading}
            </div>
          )}
          <div ref={rest}>{controls}</div>
          {placement === "row" && <div aria-hidden="true" className="flex-1" />}
        </div>
      )}
      {!isSideBySide &&
        placement === "behind" &&
        backdrop &&
        isShown &&
        createPortal(
          <div
            style={{ "--artwork-shape": shape } as CSSProperties}
            className="relative"
          >
            {artwork("bleed")}
            {/* Under Reduce effects, which draws no mask, the picture's
                foot fades into Carbon instead, down to the screen's foot. */}
            <div className="playing-picture-foot" />
            {/* The header's words stay clear on any picture. */}
            <div className="playing-picture-shade" />
          </div>,
          backdrop,
        )}
      <FailedPressAnnouncement said={failed.said} />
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
