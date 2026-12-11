import type { SensorMeasure } from "@meetsanctum/app-sdk";
import {
  CircleDot,
  Droplet,
  Flame,
  Footprints,
  Lightbulb,
  LightbulbOff,
  Plug,
  Radio,
  Snowflake,
  Sun,
  Thermometer,
  type LucideIcon,
} from "lucide-react";
import {
  type CSSProperties,
  memo,
  type PointerEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { contactIcon } from "./contact-icons";
import { useWords } from "./language";
import { lightWords } from "./light-words";
import { MediaRound, MediaText } from "./media-round";
import { useShowFailed } from "./show-failed";
import type { Tile } from "./tiles";
import { useThrottledSend } from "./use-throttled-send";

// How far a finger moves before a press becomes a drag, in px.
const dragAfter = 8;
// How long a dragged level shows before the light's own state takes over
// again, if no answer changes it first, in ms.
const holdPreview = 3_000;

const clamp = (level: number) => Math.max(0, Math.min(100, Math.round(level)));

type Drag = {
  pointerId: number;
  x: number;
  y: number;
  from: number;
  level: number;
  width: number;
  active: boolean;
};

// The level a drag has reached where the finger is: the tile's whole width
// is 100%.
const levelAt = (at: Drag, clientX: number) =>
  clamp(at.from + ((clientX - at.x) / at.width) * 100);

// A light or switch on the grid: frosted glass when off; on, a switch turns
// white and a light takes its own colour, with Carbon text on both. Tapping
// switches it; where it also opens a detail, as the shell's tiles do, its
// round icon switches it and the rest opens the detail, offline too.
// Dragging across a light that dims sets its brightness, which the lit part
// of the tile shows; the rest is washed out. The level goes out once the
// finger lifts: the core remembers the last level a light was asked for, so
// levels a drag passed through would otherwise be what a drag ending in off
// comes back at. Keyboards and screen readers get the same as a slider
// beside the tile's button. A remote's tile switches nothing: it turns white
// with its press for a moment, and tapping anywhere opens its detail, as it
// does a sensor's, which shows its readings, a motion sensor's, white while
// it sees motion, and a contact sensor's, white while it is open; its icon
// is dashed while nothing is known of it, since a closed one would say more.
// A sensor that reads the temperature shows it where its icon would be, as
// a thermostat does, and what else it reads under its name, each reading
// after its measure's icon.
// A thermostat's tile opens its detail too. It shows the temperature it
// goes by where a round would be, in Ember while it heats and Sky while it
// cools, and its name alone, on one line: what it is doing goes to screen
// readers, and a line under the name only says what is wrong. One with no
// temperature shows a flame there, or a snowflake while it cools. A media player's opens its detail too,
// where it plays and pauses: it shows what the device is while nothing
// plays, and the picture of what plays while it plays or is paused, which
// the icon becomes (media-round.tsx), with what plays under its name. Only
// a light's or a switch's icon sits in a round, since pressing it acts at
// once: a tile that opens its detail shows its icon alone. So does a
// switch's whose device a tap must not turn off, a washing machine's or a
// fridge's, which opens its detail too, where it is switched; a switch
// shows its device's own icon, an appliance's, where the tile has one.
// A tile for several lights together, such as a room's Lights tile, gives
// its own icon and a name that says whose lights they are, which screen
// readers hear in place of the tile's. It draws again only when its tile or
// handlers change: a home's change otherwise drew every tile again.
export const DeviceTile = memo(function DeviceTile(props: {
  tile: Tile;
  onToggle: (tile: Tile) => void;
  onDim: (tile: Tile, brightness: number) => void;
  /** Opens the device's detail, which its icon then leaves to switching. */
  onOpen?: (tile: Tile) => void;
  /** An icon in place of its kind's, such as a room's Lights tile's power. */
  icon?: LucideIcon;
  /** What screen readers call it in place of its name: "Lights in Kitchen". */
  label?: string;
}) {
  const { tile, onOpen } = props;
  const label = props.label ?? tile.name;
  const { language, words } = useWords(lightWords);
  const descriptionId = useId();
  const [preview, setPreview] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const clearing = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A failed command leaves the light as it was, so a dragged or stepped
  // level it was holding goes too.
  const { surface, wash } = useShowFailed(tile.failures, () => {
    if (drag.current) return;
    clearTimeout(clearing.current);
    setPreview(null);
  });
  const canDim = tile.dims && !tile.disabled;
  const dimmer = useThrottledSend<number>(
    (level) => props.onDim(tile, level),
    canDim,
  );

  useEffect(() => {
    if (!canDim) {
      drag.current = null;
      setDragging(false);
      setPreview(null);
      clearTimeout(clearing.current);
    }
  }, [canDim]);

  // The light's own state takes over again once it changes, unless a drag
  // is still going.
  useEffect(() => {
    if (!drag.current) setPreview(null);
  }, [tile.on, tile.brightness]);
  useEffect(() => () => clearTimeout(clearing.current), []);

  const show = (level: number) => {
    clearTimeout(clearing.current);
    setPreview(level);
  };
  // The dragged or stepped level shows until the core answers.
  const hold = () => {
    clearTimeout(clearing.current);
    clearing.current = setTimeout(() => setPreview(null), holdPreview);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // A second finger neither starts a drag nor takes over the first one's.
    if (event.isPrimary === false) return;
    dragged.current = false;
    if (!canDim || event.button !== 0) return;
    const from = tile.on ? (tile.brightness ?? 0) : 0;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from,
      level: from,
      // The icon starts drags too, across the whole tile.
      width: surface.current?.offsetWidth || 1,
      active: false,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const at = drag.current;
    if (!at || at.pointerId !== event.pointerId) return;
    const across = event.clientX - at.x;
    const down = event.clientY - at.y;
    if (!at.active) {
      // A move that is mostly up or down scrolls the page instead, and is
      // not a tap either.
      if (Math.abs(down) > dragAfter && Math.abs(down) > Math.abs(across)) {
        drag.current = null;
        dragged.current = true;
        return;
      }
      if (Math.abs(across) < dragAfter) return;
      at.active = true;
      setDragging(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    at.level = levelAt(at, event.clientX);
    show(at.level);
  };
  const onPointerEnd = (event: PointerEvent<HTMLButtonElement>) => {
    const at = drag.current;
    if (!at || at.pointerId !== event.pointerId) return;
    drag.current = null;
    if (at.active) {
      dragged.current = true;
      setDragging(false);
      if (canDim && at.level !== at.from) props.onDim(tile, at.level);
      hold();
    }
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    // A browser can release a finger past the last move it reported.
    const at = drag.current;
    if (!at || at.pointerId !== event.pointerId) return;
    if (at.active) {
      at.level = levelAt(at, event.clientX);
      show(at.level);
    }
    onPointerEnd(event);
  };
  const onPointerCancel = (event: PointerEvent<HTMLButtonElement>) => {
    const at = drag.current;
    if (at?.pointerId !== event.pointerId) return;
    // Once a sideways drag has started the browser no longer scrolls, so a
    // cancel then comes from around the page, such as a host app that
    // reports a lifted finger as cancelled: the drag ends where it was.
    if (at.active) {
      onPointerEnd(event);
      return;
    }
    // A press cancelled before it becomes a drag has no preview of its own.
    drag.current = null;
    dragged.current = true;
  };

  // A drag or a swipe that ends over the tile is not a tap. A click no
  // pointer made (detail 0), as from a key, always is.
  const tapped = (event: MouseEvent) => {
    const moved = dragged.current;
    dragged.current = false;
    return !moved || event.detail === 0;
  };
  const gestures = {
    onPointerDown,
    onPointerMove,
    onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => {
      // Before capture starts, a mouse can leave and release elsewhere.
      if (drag.current?.pointerId === event.pointerId && !drag.current.active) {
        drag.current = null;
      }
    },
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => {
      // A child can lose its implicit capture when the button starts a drag.
      if (event.target === event.currentTarget) onPointerEnd(event);
    },
  };

  const level = preview ?? (tile.on ? tile.brightness : undefined);
  const on = preview === null ? tile.on : preview > 0;
  const look =
    preview === null ? tile.look : tile.kind === "light" && on ? "lit" : "off";
  const status =
    preview === null
      ? tile.status
      : preview > 0
        ? words.level(preview)
        : words.off;
  const switches =
    (tile.kind === "light" || tile.kind === "switch") && !tile.opensPage;
  const plays = tile.kind === "media";
  const playbackDescription =
    plays && onOpen ? tile.media?.playbackDescription : undefined;
  const canToggle = !tile.disabled && switches;
  // The round icon switches it only where the rest opens the detail.
  const iconSwitches = onOpen !== undefined && switches;
  const Icon =
    props.icon ??
    tile.icon ??
    (tile.kind === "unknown"
      ? // The general icon, as an unknown device has in Settings.
        Radio
      : tile.kind === "button"
        ? CircleDot
        : tile.kind === "sensor"
          ? sensorIcon(tile.measures)
          : tile.kind === "motion"
            ? Footprints
            : tile.kind === "contact"
              ? contactIcon(tile.shownAs, tile.contact?.open === true)
              : tile.kind === "thermostat"
                ? tile.action === "cooling"
                  ? Snowflake
                  : Flame
                : tile.kind === "switch"
                  ? Plug
                  : on
                    ? Lightbulb
                    : LightbulbOff);
  const statusLook =
    "text-[13px] font-medium text-(--tile-secondary) group-data-[look=lit]:text-(--carbon)/65 group-data-[look=on]:text-(--tile-on-ink)/65";
  const dashed = tile.kind === "contact" && !tile.contact ? "3 3" : undefined;
  // A round sits behind the icon only where pressing it acts at once: a
  // light's or a switch's. A tile that opens its detail shows its icon
  // alone.
  const iconLook =
    "grid size-10 shrink-0 place-items-center rounded-full bg-(--tile-chip) data-[look=lit]:bg-white/55 data-[look=on]:bg-(--tile-on-ink)/8";

  return (
    <div className="relative col-span-3 flex min-w-0 rounded-lg has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50">
      <button
        ref={surface}
        type="button"
        aria-pressed={onOpen || !switches ? undefined : on}
        aria-haspopup={onOpen ? "dialog" : undefined}
        aria-describedby={playbackDescription ? descriptionId : undefined}
        aria-label={
          tile.readingLine
            ? `${label}, ${tile.readingLine.spoken}`
            : onOpen || tile.statusSpokenOnly
              ? status
                ? `${label}, ${status}`
                : label
              : props.label
        }
        lang={onOpen && preview !== null ? language : undefined}
        disabled={!onOpen && !canToggle}
        data-look={look}
        data-dragging={dragging ? "" : undefined}
        data-faded={tile.disabled || tile.faded ? "" : undefined}
        {...gestures}
        onClick={(event) => {
          if (!tapped(event.nativeEvent)) return;
          if (onOpen) onOpen(tile);
          else if (canToggle) props.onToggle(tile);
        }}
        style={
          tile.colour
            ? ({ "--tile-colour": tile.colour } as CSSProperties)
            : undefined
        }
        className="group relative flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-lg bg-(--tile) px-3.5 py-3 text-left text-(--tile-ink) frosted outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 data-faded:opacity-50 data-[look=lit]:bg-(--tile-colour) data-[look=lit]:text-(--carbon) data-[look=on]:bg-(--tile-on) data-[look=on]:text-(--tile-on-ink) [touch-action:pan-y]"
      >
        {canDim && look === "lit" && level !== undefined && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 origin-right bg-white/50 transition-transform duration-150 group-data-dragging:transition-none motion-reduce:transition-none"
            style={{ transform: `scaleX(${(100 - level) / 100})` }}
          />
        )}
        <span
          ref={wash}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-(--danger) opacity-0"
        />
        {iconSwitches ? (
          // Room for the icon's own button, which sits over it.
          <span aria-hidden="true" className="size-10 shrink-0" />
        ) : plays ? (
          <MediaRound tile={tile} />
        ) : tile.kind === "thermostat" || tile.temperature ? (
          <span
            aria-hidden="true"
            data-action={tile.action}
            className="relative flex h-10 min-w-10 shrink-0 items-center justify-center data-[action=cooling]:text-(--sky-text) data-[action=heating]:text-(--ember-text)"
          >
            {tile.temperature ? (
              <Degrees text={tile.temperature} />
            ) : (
              <Icon aria-hidden="true" className="size-[18px]" />
            )}
          </span>
        ) : (
          <span
            data-look={look}
            className={
              switches
                ? `relative ${iconLook}`
                : "relative grid size-10 shrink-0 place-items-center"
            }
          >
            <Icon
              aria-hidden="true"
              className="size-[18px]"
              strokeDasharray={dashed}
            />
          </span>
        )}
        {plays ? (
          <MediaText
            name={tile.name}
            status={status}
            scrolls={tile.media?.scrollStatus === true}
            statusLook={statusLook}
          />
        ) : (
          <span className="relative flex min-w-0 flex-col gap-px leading-tight">
            {/* A name keeps to one line on every tile, even one with no
                status under it, so tiles in a row line up. */}
            <span className="truncate text-sm font-medium">{tile.name}</span>
            {/* A tile with nothing to say shows its name alone. */}
            {tile.readingLine ? (
              <ReadingLine line={tile.readingLine} look={statusLook} />
            ) : (
              status &&
              !tile.statusSpokenOnly && (
                <span
                  lang={preview === null ? undefined : language}
                  className={`truncate ${statusLook}`}
                >
                  {status}
                </span>
              )
            )}
          </span>
        )}
      </button>
      {playbackDescription && (
        <span id={descriptionId} lang={language} hidden>
          {playbackDescription}
        </span>
      )}
      {iconSwitches && (
        <button
          type="button"
          aria-label={label}
          aria-pressed={on}
          disabled={!canToggle}
          data-look={look}
          {...gestures}
          onClick={(event) => {
            if (tapped(event.nativeEvent)) props.onToggle(tile);
          }}
          className={`absolute top-1/2 left-3.5 -translate-y-1/2 text-(--tile-ink) outline-none select-none hover:ring-2 hover:ring-current/35 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 disabled:hover:ring-0 data-[look=lit]:text-(--carbon) data-[look=on]:text-(--tile-on-ink) [touch-action:pan-y] ${iconLook}`}
        >
          <Icon aria-hidden="true" className="size-[18px]" />
        </button>
      )}
      {canDim && (
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={level ?? 0}
          lang={language}
          aria-label={words.brightnessOf(label)}
          aria-valuetext={on ? words.level(level ?? 0) : words.off}
          onChange={(event) => {
            const brightness = Number(event.target.value);
            show(brightness);
            dimmer.send(brightness);
            hold();
          }}
          onBlur={() => {
            dimmer.flush();
            hold();
          }}
          className="sr-only"
        />
      )}
    </div>
  );
});

// A sensor's icon by what it measures: a thermometer while it measures the
// temperature, else the light level's sun where that is all it measures, as
// a motion sensor's, else humidity's droplet.
function sensorIcon(measures: Tile["measures"]) {
  if (!measures || measures.includes("temperature")) return Thermometer;
  return measures.every((measure) => measure === "illuminance") ? Sun : Droplet;
}

const readingIcons = {
  temperature: Thermometer,
  humidity: Droplet,
  illuminance: Sun,
} satisfies Record<SensorMeasure, LucideIcon>;

// A sensor's line under its name: what is wrong, then each reading after
// its measure's icon, which the room's line on Home has too, in the line's
// size and colour. The icons part the readings, so no dot sits between
// them. Screen readers hear the tile's label instead.
function ReadingLine(props: {
  line: NonNullable<Tile["readingLine"]>;
  look: string;
}) {
  const { note, readings } = props.line;
  if (!note && readings.length === 0) return null;
  return (
    <span
      aria-hidden="true"
      className={`flex min-w-0 items-center gap-2.5 overflow-hidden whitespace-nowrap ${props.look}`}
    >
      {note && <span className="truncate">{note}</span>}
      {readings.map(({ measure, text }) => {
        const Icon = readingIcons[measure];
        return (
          <span
            key={measure}
            className="inline-flex shrink-0 items-center gap-[3px] tabular-nums"
          >
            <Icon className="size-[13px] shrink-0 stroke-[2.25]" />
            {text}
          </span>
        );
      })}
    </span>
  );
}

// A thermostat's temperature where a round would be: 17 px, its figures
// all one width so a changing tenth doesn't shift it, its degree sign
// smaller and raised so "19.5°" fits the round's 40 px. One that doesn't,
// as a sensor's "−12.5°" outdoors, widens its place rather than lose a
// figure.
function Degrees(props: { text: string }) {
  const degree = props.text.endsWith("°");
  const value = degree ? props.text.slice(0, -1) : props.text;
  return (
    <span className="flex items-start text-[17px] leading-none font-semibold tracking-[-0.03em] whitespace-nowrap tabular-nums">
      {value}
      {degree && <span className="mt-[0.12em] text-[0.6em]">°</span>}
    </span>
  );
}
