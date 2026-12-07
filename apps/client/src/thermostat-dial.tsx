import {
  sameThermostatTarget,
  targetOf,
  takesTarget,
  type Language,
  type TemperatureUnit,
  type ThermostatFeatures,
  type ThermostatRange,
  type ThermostatState,
} from "@meetsanctum/app-sdk";
import {
  Button,
  icons,
  usePhone,
  useShowFailed,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import {
  degreesText,
  dialSideOf,
  doingOf,
  doingWords,
  rangeOf,
  snapTarget,
  type Doing,
} from "./thermostat";
import { thermostatWords } from "./thermostat-words";
import { tileWords } from "./tile-words";

// A thermostat's dial, after Home Assistant's thermostat card: a thick ring
// over the device's range of targets, traced in Ember from its start, faint
// up to the temperature it goes by and full from there to its target, with
// a White knob at the target that a finger or the mouse drags round the
// ring. In its middle, what it is doing, that temperature large with its
// tenth small beside it, and its target with a flame. While a target is
// set, by the knob, the keyboard or − and +, the new target takes the
// middle at once, and the temperature comes back a moment after the last
// change; a change goes out half a second after the last press, or when the
// knob is let go, so a device that takes commands slowly gets one, not
// three. Off shows the last target faint, with no trace or knob, and − and
// + dimmed in place, as they are at the ends of the range and while it is
// offline. It is 300 px across on a phone and 30% larger elsewhere. The
// glow while it heats is a plain gradient, with no blur, so Reduce effects
// keeps it; nothing on it moves of itself, so Reduce motion has nothing to
// still. For a screen reader the knob is a slider, saying the temperature
// and the target.

const box = { width: 300, height: 284 };
const centre = { x: 150, y: 150 };
const radius = 120;
const ring = 18;
// The middle's lines, in px: the big number sits on the ring's centre, the
// label above it and the line under it, whichever of those it shows.
const middle = { line: 20, gap: 4, number: 76 };
const middleTop = centre.y - middle.number / 2 - middle.gap - middle.line;
// The ring runs clockwise from the bottom left to the bottom right.
const startAngle = 135;
const sweep = 270;
// How long after the last press a change goes out, and how long after it
// the temperature takes the middle back, in ms.
const sendAfter = 500;
const showFor = 1_500;
// Fall back to the last known target if no command update reaches the dial.
const holdFor = 90_000;

type Range = ThermostatRange;

const fractionOf = (range: Range, value: number) =>
  Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min)));

function pointAt(range: Range, value: number) {
  const angle =
    ((startAngle + fractionOf(range, value) * sweep) * Math.PI) / 180;
  return {
    x: centre.x + radius * Math.cos(angle),
    y: centre.y + radius * Math.sin(angle),
  };
}

// The ring from one value to another, clockwise.
function arc(range: Range, from: number, to: number) {
  const a = pointAt(range, from);
  const b = pointAt(range, to);
  const large = (fractionOf(range, to) - fractionOf(range, from)) * sweep > 180;
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${large ? 1 : 0} 1 ${b.x} ${b.y}`;
}

/** The value on the ring nearest a point in the dial's own px. */
export function valueAtPoint(range: Range, x: number, y: number) {
  const degrees = (Math.atan2(y - centre.y, x - centre.x) * 180) / Math.PI;
  let along = (((degrees - startAngle) % 360) + 360) % 360;
  // In the opening at the bottom, the nearer end.
  if (along > sweep) along = along > sweep + (360 - sweep) / 2 ? 0 : sweep;
  return snapTarget(
    range,
    range.min + (along / sweep) * (range.max - range.min),
  );
}

// A temperature as the middle shows it: its whole degrees large, its tenth
// small beside them, in the home's unit and language ("17", ",5" in German).
function NumberParts(props: {
  language: Language;
  unit: TemperatureUnit;
  value: number;
  faint?: boolean;
}) {
  const text = degreesText(props.language, props.unit, props.value).replace(
    /°[CF]?$/,
    "",
  );
  const [, whole, tenth] = /^(-?\d+)([.,]\d)?$/.exec(text) ?? [, text, ""];
  return (
    <span
      aria-hidden="true"
      data-faint={props.faint ? "" : undefined}
      className="inline-flex items-stretch font-light tracking-[-0.02em] text-white tabular-nums data-faint:text-white/45"
    >
      <span className="text-[76px] leading-[76px]">{whole}</span>
      <span className="flex flex-col justify-between pt-1.5 pb-1 pl-px">
        <span className="text-[22px] leading-[22px]">°</span>
        <span className="text-[26px] leading-[26px]">{tenth}</span>
      </span>
    </span>
  );
}

export function ThermostatDial(props: {
  features: ThermostatFeatures;
  state: ThermostatState | null;
  /**
   * Whether the temperature it goes by is one it can't have, which the
   * middle says where that temperature would be.
   */
  readingError: boolean;
  /** While it is offline: its last state, faint, and nothing to press. */
  offline: boolean;
  unit: TemperatureUnit;
  /** Targets sent that didn't work, each shaking the knob once. */
  failures?: number;
  /** Sends a new target. */
  onTarget: (target: number) => void;
}) {
  const { features, state, unit } = props;
  // The side it sets, and that side's targets.
  const side = dialSideOf(features, state);
  const range = rangeOf(features, side);
  const { language, words } = useWords(thermostatWords);
  const isPhone = usePhone();
  const scale = isPhone ? 1 : 1.3;
  // The target being set here, and whether it has the middle.
  const [draft, setDraft] = useState<number | null>(null);
  const [isSetting, setIsSetting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const timers = useRef<{
    send?: { timer: ReturnType<typeof setTimeout>; submit: () => void };
    back?: ReturnType<typeof setTimeout>;
    hold?: ReturnType<typeof setTimeout>;
  }>({});
  // A target that didn't work gives way to the device's own at once.
  const failed = useShowFailed<HTMLDivElement>(props.failures, () => {
    clearTimeout(timers.current.hold);
    clearTimeout(timers.current.back);
    setDraft(null);
    setIsSetting(false);
  });

  useEffect(() => {
    const own = timers.current;
    setDraft(null);
    setIsSetting(false);
    setDragging(false);
    // Finish the previous side's adjustment before showing the next side.
    return () => {
      const pending = own.send;
      clearTimeout(pending?.timer);
      own.send = undefined;
      clearTimeout(own.back);
      clearTimeout(own.hold);
      pending?.submit();
    };
  }, [side]);
  // The core shows a target as soon as it is pending and restores the
  // reported target on failure. Once it shows the draft, let it take over.
  const shown = state?.[targetOf[side]] ?? undefined;
  const latestState = useRef(state);
  latestState.current = state;
  useEffect(() => {
    if (
      draft !== null &&
      shown !== undefined &&
      sameThermostatTarget(range.step, shown, draft) &&
      !timers.current.send &&
      !dragging
    ) {
      clearTimeout(timers.current.hold);
      setDraft(null);
    }
  }, [draft, shown, range.step, dragging]);

  const doing: Doing | null = state ? doingOf(state) : null;
  const isOff = doing === "off";
  // The steps must stay within the device's matching tolerance even at
  // the largest magnitude in the range.
  const rounding = (Math.abs(range.min) + Math.abs(range.max)) * Number.EPSILON;
  const canSet =
    !props.offline &&
    state !== null &&
    !isOff &&
    Number.isSafeInteger(Math.ceil((range.max - range.min) / range.step)) &&
    sameThermostatTarget(range.step, 0, rounding);
  const target = draft ?? shown ?? range.min;
  // The target the last press left, before React draws it, so presses in
  // quick succession each take a step.
  const latest = useRef(target);
  latest.current = target;

  const submit = (to: number) => {
    const current = latestState.current?.[targetOf[side]] ?? undefined;
    if (
      !takesTarget(range, to) ||
      (current !== undefined && sameThermostatTarget(range.step, current, to))
    ) {
      return false;
    }
    // A queued submission keeps the callback and side from its adjustment.
    props.onTarget(to);
    return true;
  };
  const send = (to: number) => {
    clearTimeout(timers.current.send?.timer);
    timers.current.send = undefined;
    if (!submit(to)) {
      setDraft(null);
      return;
    }
    clearTimeout(timers.current.hold);
    timers.current.hold = setTimeout(() => setDraft(null), holdFor);
  };
  // Shows a new target in the middle at once, and sends it once the presses
  // stop, unless a drag sends it when the knob is let go.
  const change = (to: number, sendLater = true) => {
    if (!canSet) return;
    clearTimeout(timers.current.hold);
    latest.current = to;
    setDraft(to);
    setIsSetting(true);
    clearTimeout(timers.current.back);
    timers.current.back = setTimeout(() => setIsSetting(false), showFor);
    clearTimeout(timers.current.send?.timer);
    timers.current.send = undefined;
    if (sendLater) {
      timers.current.send = {
        timer: setTimeout(() => send(to), sendAfter),
        submit: () => submit(to),
      };
    }
  };
  const stepBy = (steps: number) =>
    change(snapTarget(range, latest.current + steps * range.step));

  const pointValue = (event: PointerEvent) => {
    const rect = surface.current!.getBoundingClientRect();
    return valueAtPoint(
      range,
      ((event.clientX - rect.left) / rect.width) * box.width,
      ((event.clientY - rect.top) / rect.height) * box.height,
    );
  };
  const drag = {
    onPointerDown: (event: PointerEvent<Element>) => {
      if (!canSet || event.button !== 0 || event.isPrimary === false) return;
      // The knob's drag is its own, never a swipe to the next page.
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDragging(true);
      change(pointValue(event), false);
    },
    onPointerMove: (event: PointerEvent<Element>) => {
      if (dragging) change(pointValue(event), false);
    },
    onPointerUp: (event: PointerEvent<Element>) => {
      if (!dragging) return;
      setDragging(false);
      const to = pointValue(event);
      change(to, false);
      send(to);
    },
    onPointerCancel: () => {
      if (!dragging) return;
      setDragging(false);
      if (draft !== null) send(draft);
    },
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by: Record<string, number> = {
      ArrowUp: 1,
      ArrowRight: 1,
      ArrowDown: -1,
      ArrowLeft: -1,
      PageUp: Math.max(1, Math.round(1 / range.step)),
      PageDown: -Math.max(1, Math.round(1 / range.step)),
    };
    if (event.key in by) stepBy(by[event.key]!);
    else if (event.key === "Home") change(range.min);
    else if (event.key === "End") change(snapTarget(range, range.max));
    else return;
    event.preventDefault();
  };

  const text = (value: number) => degreesText(language, unit, value);
  const now = state?.temperature ?? null;
  const showsNew = isSetting && draft !== null;
  const heating = !props.offline && doing === "heating";
  const traced = !props.offline && state !== null && !isOff;
  const reach = now === null ? target : Math.min(now, target);
  const label = props.offline
    ? words.offline
    : showsNew
      ? words.newTarget
      : doing === null
        ? ""
        : words[doing];
  const sensorError = !props.offline && now === null && props.readingError;
  const spoken =
    state === null
      ? label
      : sensorError
        ? isOff
          ? words.dialErrorOff
          : doing === "heating"
            ? words.dialErrorHeating(text(target))
            : doing === "cooling"
              ? words.dialErrorCooling(text(target))
              : words.dialErrorIdle(text(target))
        : now === null
          ? words.dialTargetOnly(doingWords(language, doing!, text(target)))
          : isOff
            ? words.dialOff(text(now))
            : doing === "heating"
              ? words.dialHeating(text(now), text(target))
              : doing === "cooling"
                ? words.dialCooling(text(now), text(target))
                : words.dialIdle(text(now), text(target));
  const lower = snapTarget(range, target - range.step);
  const raise = snapTarget(range, target + range.step);
  const knob = pointAt(range, target);
  const nowPoint = now === null ? null : pointAt(range, now);
  const big = showsNew || now === null ? target : now;

  return (
    <div
      lang={language}
      style={{ width: box.width * scale, height: box.height * scale }}
      className="mx-auto"
    >
      <div
        ref={surface}
        style={{ width: box.width, height: box.height, scale }}
        className="relative origin-top-left"
      >
        {heating && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-10 bg-[radial-gradient(closest-side,--alpha(var(--ember)/20%),--alpha(var(--ember)/7%)_55%,transparent)]"
          />
        )}
        <svg
          aria-hidden="true"
          width={box.width}
          height={box.height}
          viewBox={`0 0 ${box.width} ${box.height}`}
          fill="none"
          strokeLinecap="round"
          strokeWidth={ring}
          className="absolute inset-0"
        >
          <path
            d={
              traced
                ? arc(range, target, range.max)
                : arc(range, range.min, range.max)
            }
            className="stroke-white/12"
          />
          {traced && (
            <>
              <path
                d={arc(range, range.min, reach)}
                className="stroke-(--ember-on-carbon)/38"
              />
              {reach < target && (
                <path
                  d={arc(range, reach, target)}
                  className="stroke-(--ember-on-carbon)"
                />
              )}
              {nowPoint && (
                <circle
                  cx={nowPoint.x}
                  cy={nowPoint.y}
                  r={3.5}
                  strokeWidth={0}
                  className="fill-black/70"
                />
              )}
            </>
          )}
          {/* What a finger or the mouse drags: the whole ring. */}
          {canSet && (
            <path
              d={arc(range, range.min, range.max)}
              strokeWidth={44}
              stroke="transparent"
              pointerEvents="stroke"
              className="cursor-grab touch-none data-dragging:cursor-grabbing"
              data-dragging={dragging ? "" : undefined}
              {...drag}
            />
          )}
        </svg>
        {canSet && (
          <div
            role="slider"
            tabIndex={0}
            aria-label={words.target}
            aria-valuemin={range.min}
            aria-valuemax={range.max}
            aria-valuenow={target}
            aria-valuetext={spoken}
            onKeyDown={onKeyDown}
            ref={failed.surface}
            style={{ left: knob.x - 22, top: knob.y - 22 }}
            className="absolute grid size-11 cursor-grab touch-none place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            {...drag}
          >
            {/* The knob, here so that a failure shakes it. */}
            <span
              aria-hidden="true"
              className="relative size-7 rounded-full border-4 border-(--ember-on-carbon) bg-white"
            >
              <span
                ref={failed.wash}
                className="absolute -inset-1 rounded-full bg-(--danger) opacity-0"
              />
            </span>
          </div>
        )}
        <div
          role="status"
          aria-label={spoken}
          style={{ top: middleTop }}
          className="pointer-events-none absolute inset-x-[50px] flex flex-col items-center gap-1 text-center"
        >
          <span
            data-heating={heating && !showsNew ? "" : undefined}
            className="min-h-5 text-[15px] leading-5 font-medium text-(--silver) data-heating:text-(--ember-on-carbon)"
          >
            {label}
          </span>
          {state && (
            <NumberParts
              language={language}
              unit={unit}
              value={big}
              faint={props.offline}
            />
          )}
          {state && now !== null && (
            <span
              data-heating={heating && !showsNew ? "" : undefined}
              data-faint={isOff || props.offline ? "" : undefined}
              className="inline-flex items-center gap-1.5 text-[15px] leading-5 font-medium text-(--silver) data-heating:text-(--ember-on-carbon) data-faint:text-white/40"
            >
              {showsNew ? (
                <icons.Thermometer aria-hidden="true" className="size-4" />
              ) : (
                <icons.Flame aria-hidden="true" className="size-4" />
              )}
              {showsNew ? text(now) : text(target)}
            </span>
          )}
          {state && sensorError && (
            <span className="text-[15px] leading-5 font-medium text-(--silver)">
              {tileWords[language].sensorError}
            </span>
          )}
        </div>
        <Button
          variant="ring"
          size="round"
          aria-label={words.lower(text(lower))}
          disabled={!canSet || lower >= target}
          onClick={() => stepBy(-1)}
          className="absolute top-[232px] left-[91px]"
        >
          <icons.Minus aria-hidden="true" strokeWidth={1.75} />
        </Button>
        <Button
          variant="ring"
          size="round"
          aria-label={words.raise(text(raise))}
          disabled={!canSet || raise <= target}
          onClick={() => stepBy(1)}
          className="absolute top-[232px] left-[161px]"
        >
          <icons.Plus aria-hidden="true" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}
