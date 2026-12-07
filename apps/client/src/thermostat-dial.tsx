import {
  sameThermostatTarget,
  targetOf,
  thermostat as thermostatKind,
  type Language,
  type TemperatureUnit,
  type ThermostatCommand,
  type ThermostatFeatures,
  type ThermostatRange,
  type ThermostatSide,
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
  doingOf,
  doingWords,
  rangeOf,
  rangeText,
  ringOf,
  snapTarget,
  type Doing,
} from "./thermostat";
import {
  dialModeOf,
  moveBoth,
  moveSide,
  type DialMode,
  type Range,
} from "./thermostat-targets";
import { thermostatWords } from "./thermostat-words";
import { tileWords } from "./tile-words";

// A thermostat's dial, after Home Assistant's thermostat card: a thick ring
// over the targets the device takes, with a White knob at its target that
// a finger or the mouse drags round the ring, ringed in Ember for a
// heating target and Sky for a cooling one. Heating traces in Ember from
// the ring's start, faint up to the temperature it goes by and full from
// there to its target, the way still to go; cooling traces in Sky the other
// way, full from its target up to the temperature and faint from there to
// the ring's end. In its middle, what it is doing, that temperature large
// with its tenth small beside it, and its target with a flame or a
// snowflake. While a target is set, by the knob, the keyboard or − and +,
// the new target takes the middle at once, and the temperature comes back a
// moment after the last change; a change goes out half a second after the
// last press, or when the knob is let go, so a device that takes commands
// slowly gets one, not three. − and + are outlined in the colour of the
// target they move.
//
// In auto it keeps a range: two knobs, Ember at the heating target and Sky
// at the cooling one, with the band between them traced faint, and under
// the temperature the two targets as buttons. Pressing one chooses it, and
// the other fades: − and + move the one chosen. Pressing it again lets go,
// and White − and + move the whole range. Dragging a knob chooses it too,
// and a target pushed into the device's gap pushes the other along
// (thermostat-targets.ts).
//
// Off shows the last target faint, with no trace or knob, and − and +
// dimmed in place, as they are at the ends of the range and while it is
// offline. It is 300 px across on a phone and 30% larger elsewhere. The
// glow while it heats or cools is a plain gradient, with no blur, so Reduce
// effects keeps it; nothing on it moves of itself, so Reduce motion has
// nothing to still. For a screen reader each knob is a slider, saying the
// temperature and its target.

const box = { width: 300, height: 284 };
const centre = { x: 150, y: 150 };
const radius = 120;
const ring = 18;
// The middle's lines, in px: the big number sits on the ring's centre, the
// label above it and the line under it, whichever of those it shows. In
// auto they sit higher, to leave room for the targets under the number.
const middle = { line: 20, gap: 4, number: 76 };
const middleTop = centre.y - middle.number / 2 - middle.gap - middle.line;
const autoLift = 22;
const targetsTop =
  middleTop - autoLift + middle.line + middle.gap * 2 + middle.number;
// The ring runs clockwise from the bottom left to the bottom right.
const startAngle = 135;
const sweep = 270;
// How long after the last press a change goes out, and how long after it
// the temperature takes the middle back, in ms.
const sendAfter = 500;
const showFor = 1_500;
// Fall back to the last known target if no command update reaches the dial.
const holdFor = 90_000;

type Ring = ThermostatRange;
/** The targets a dial is setting, before the device reports them. */
type Draft = Partial<Range>;

const fractionOf = (ring: Ring, value: number) =>
  Math.min(1, Math.max(0, (value - ring.min) / (ring.max - ring.min)));

function pointAt(ring: Ring, value: number) {
  const angle =
    ((startAngle + fractionOf(ring, value) * sweep) * Math.PI) / 180;
  return {
    x: centre.x + radius * Math.cos(angle),
    y: centre.y + radius * Math.sin(angle),
  };
}

// The ring from one value to another, clockwise.
function arc(ring: Ring, from: number, to: number) {
  const a = pointAt(ring, from);
  const b = pointAt(ring, to);
  const large = (fractionOf(ring, to) - fractionOf(ring, from)) * sweep > 180;
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${large ? 1 : 0} 1 ${b.x} ${b.y}`;
}

// The value on the ring nearest a point in the dial's own px, before it
// is put on a side's steps.
function valueAt(ring: Ring, x: number, y: number) {
  const degrees = (Math.atan2(y - centre.y, x - centre.x) * 180) / Math.PI;
  let along = (((degrees - startAngle) % 360) + 360) % 360;
  // In the opening at the bottom, the nearer end.
  if (along > sweep) along = along > sweep + (360 - sweep) / 2 ? 0 : sweep;
  return ring.min + (along / sweep) * (ring.max - ring.min);
}

/** The target on the ring nearest a point in the dial's own px. */
export const valueAtPoint = (ring: Ring, x: number, y: number) =>
  snapTarget(ring, valueAt(ring, x, y));

const ember = {
  stroke: "stroke-(--ember-on-carbon)",
  faint: "stroke-(--ember-on-carbon)/38",
  border: "border-(--ember-on-carbon)",
} as const;
const sky = {
  stroke: "stroke-(--sky-on-carbon)",
  faint: "stroke-(--sky-on-carbon)/38",
  border: "border-(--sky-on-carbon)",
} as const;
const colourOf = (side: ThermostatSide) => (side === "heat" ? ember : sky);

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

const SideIcon = (props: { side: ThermostatSide }) =>
  props.side === "heat" ? (
    <icons.Flame aria-hidden="true" className="size-4" />
  ) : (
    <icons.Snowflake aria-hidden="true" className="size-4" />
  );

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
  /** Sends new targets: one side's, or in auto one or both. */
  onTargets: (targets: Draft) => void;
}) {
  const { features, state, unit } = props;
  // What it sets: one side's target, or in auto both.
  const mode: DialMode = dialModeOf(features, state);
  const auto = mode === "auto";
  const ringRange = ringOf(features);
  const { language, words } = useWords(thermostatWords);
  const isPhone = usePhone();
  const scale = isPhone ? 1 : 1.3;
  // The targets being set here, and whether a new one has the middle.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isSetting, setIsSetting] = useState(false);
  // The knob a finger or the mouse is dragging.
  const [dragging, setDragging] = useState<ThermostatSide | null>(null);
  // In auto, the target − and + move; none moves the range.
  const [chosen, setChosen] = useState<ThermostatSide | null>(null);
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
    setDragging(null);
    setChosen(null);
    // Finish the previous mode's adjustment before showing the next one.
    return () => {
      const pending = own.send;
      clearTimeout(pending?.timer);
      own.send = undefined;
      clearTimeout(own.back);
      clearTimeout(own.hold);
      pending?.submit();
    };
  }, [mode]);

  // The sides it sets, and what each takes.
  const sides: ThermostatSide[] = auto ? ["heat", "cool"] : [mode];
  const reported = (from: ThermostatState | null): Draft =>
    Object.fromEntries(
      sides.flatMap((side) => {
        const value = from?.[targetOf[side]];
        return value === null || value === undefined
          ? []
          : [[targetOf[side], value]];
      }),
    );
  const shown = reported(state);
  const latestState = useRef(state);
  latestState.current = state;
  const matches = (side: ThermostatSide, a?: number, b?: number) =>
    a !== undefined &&
    b !== undefined &&
    sameThermostatTarget(rangeOf(features, side).step, a, b);
  // The core shows a target as soon as it is pending and restores the
  // reported target on failure. Once it shows the draft, let it take over.
  const shownKey = sides.map((side) => shown[targetOf[side]]).join();
  useEffect(() => {
    if (
      draft !== null &&
      !timers.current.send &&
      dragging === null &&
      sides.every((side) => {
        const field = targetOf[side];
        return (
          draft[field] === undefined ||
          matches(side, shown[field], draft[field])
        );
      })
    ) {
      clearTimeout(timers.current.hold);
      setDraft(null);
    }
    // The sides and what they match follow the mode and the shown targets.
  }, [draft, shownKey, dragging, mode]);

  const doing: Doing | null = state ? doingOf(state) : null;
  const isOff = doing === "off";
  // The steps must stay within the device's matching tolerance even at
  // the largest magnitude in each range.
  const settable = (range: ThermostatRange) =>
    Number.isSafeInteger(Math.ceil((range.max - range.min) / range.step)) &&
    sameThermostatTarget(
      range.step,
      0,
      (Math.abs(range.min) + Math.abs(range.max)) * Number.EPSILON,
    );
  const canSet =
    !props.offline &&
    state !== null &&
    !isOff &&
    sides.every((side) => settable(rangeOf(features, side))) &&
    (!auto || (state.heatTarget !== null && state.coolTarget !== null));
  const values = { ...shown, ...draft };
  const valueOf = (side: ThermostatSide) =>
    values[targetOf[side]] ?? rangeOf(features, side).min;
  // The targets the last press left, before React draws them, so presses
  // in quick succession each take a step.
  const latest = useRef<Draft>(values);
  latest.current = values;
  const latestRange = (): Range => ({
    heatTarget: latest.current.heatTarget ?? features.heat!.min,
    coolTarget: latest.current.coolTarget ?? features.cool!.max,
  });

  // What of some targets differs from what the device reports, if the
  // device takes it: a queued submission keeps its own targets.
  const submit = (to: Draft) => {
    const now = reported(latestState.current);
    const command: ThermostatCommand = {};
    for (const side of sides) {
      const field = targetOf[side];
      const value = to[field];
      if (value !== undefined && !matches(side, now[field], value)) {
        command[field] = value;
      }
    }
    if (
      Object.keys(command).length === 0 ||
      !thermostatKind.supports(features, command)
    ) {
      return false;
    }
    props.onTargets(command);
    return true;
  };
  const send = (to: Draft) => {
    clearTimeout(timers.current.send?.timer);
    timers.current.send = undefined;
    if (!submit(to)) {
      setDraft(null);
      return;
    }
    clearTimeout(timers.current.hold);
    timers.current.hold = setTimeout(() => setDraft(null), holdFor);
  };
  // Shows new targets at once, and sends them once the presses stop,
  // unless a drag sends them when the knob is let go.
  const change = (to: Draft, sendLater = true) => {
    if (!canSet) return;
    clearTimeout(timers.current.hold);
    latest.current = { ...latest.current, ...to };
    const next = latest.current;
    setDraft(next);
    if (!auto) {
      setIsSetting(true);
      clearTimeout(timers.current.back);
      timers.current.back = setTimeout(() => setIsSetting(false), showFor);
    }
    clearTimeout(timers.current.send?.timer);
    timers.current.send = undefined;
    if (sendLater) {
      timers.current.send = {
        timer: setTimeout(() => send(next), sendAfter),
        submit: () => submit(next),
      };
    }
  };
  // One side's target moved to a value: in auto, pushing the other along.
  const moved = (side: ThermostatSide, value: number): Draft =>
    auto
      ? moveSide(features, latestRange(), side, value)
      : { [targetOf[side]]: snapTarget(rangeOf(features, side), value) };
  const stepSide = (side: ThermostatSide, steps: number) =>
    moved(
      side,
      (latest.current[targetOf[side]] ?? rangeOf(features, side).min) +
        steps * rangeOf(features, side).step,
    );
  // What − or + leaves: the chosen target's or the side's, or the range.
  const stepped = (steps: number): Draft | null =>
    auto && chosen === null
      ? moveBoth(features, latestRange(), steps)
      : stepSide(chosen ?? sides[0]!, steps);
  const changes = (to: Draft | null) =>
    to !== null &&
    sides.some(
      (side) =>
        to[targetOf[side]] !== undefined &&
        !matches(side, to[targetOf[side]], values[targetOf[side]]),
    );

  const pointSide = (event: PointerEvent): ThermostatSide => {
    if (!auto) return sides[0]!;
    // The knob nearer the point, on the ring.
    const value = pointRaw(event);
    return Math.abs(value - valueOf("heat")) <=
      Math.abs(value - valueOf("cool"))
      ? "heat"
      : "cool";
  };
  const pointRaw = (event: PointerEvent) => {
    const rect = surface.current!.getBoundingClientRect();
    return valueAt(
      ringRange,
      ((event.clientX - rect.left) / rect.width) * box.width,
      ((event.clientY - rect.top) / rect.height) * box.height,
    );
  };
  const drag = (knob?: ThermostatSide) => ({
    onPointerDown: (event: PointerEvent<Element>) => {
      if (!canSet || event.button !== 0 || event.isPrimary === false) return;
      // The knob's drag is its own, never a swipe to the next page.
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const side = knob ?? pointSide(event);
      setDragging(side);
      if (auto) setChosen(side);
      change(moved(side, pointRaw(event)), false);
    },
    onPointerMove: (event: PointerEvent<Element>) => {
      if (dragging) change(moved(dragging, pointRaw(event)), false);
    },
    onPointerUp: (event: PointerEvent<Element>) => {
      if (!dragging) return;
      const side = dragging;
      setDragging(null);
      change(moved(side, pointRaw(event)), false);
      send(latest.current);
    },
    onPointerCancel: () => {
      if (!dragging) return;
      setDragging(null);
      if (draft !== null) send(latest.current);
    },
  });
  const onKeyDown = (side: ThermostatSide) => (event: KeyboardEvent) => {
    const range = rangeOf(features, side);
    const by: Record<string, number> = {
      ArrowUp: 1,
      ArrowRight: 1,
      ArrowDown: -1,
      ArrowLeft: -1,
      PageUp: Math.max(1, Math.round(1 / range.step)),
      PageDown: -Math.max(1, Math.round(1 / range.step)),
    };
    if (event.key in by) change(stepSide(side, by[event.key]!));
    else if (event.key === "Home") change(moved(side, range.min));
    else if (event.key === "End") change(moved(side, range.max));
    else return;
    if (auto) setChosen(side);
    event.preventDefault();
  };

  const text = (value: number) => degreesText(language, unit, value);
  const now = state?.temperature ?? null;
  const showsNew = !auto && isSetting && draft !== null;
  const live = !props.offline;
  const action =
    live && (doing === "heating" || doing === "cooling") ? doing : null;
  const traced = live && state !== null && !isOff;
  // The side the label, the line under the number and a lone knob are in.
  const side: ThermostatSide = auto
    ? action === "cooling"
      ? "cool"
      : "heat"
    : sides[0]!;
  const target = valueOf(side);
  const label = props.offline
    ? words.offline
    : showsNew
      ? words.newTarget
      : doing === null
        ? ""
        : words[doing];
  const sensorError = live && now === null && props.readingError;
  const range = auto
    ? rangeText(language, unit, valueOf("heat"), valueOf("cool"))
    : null;
  // What it works towards in words, and as a screen reader hears it.
  const keeping = auto && action === null;
  const aim = keeping ? range! : text(target);
  const spoken =
    state === null
      ? label
      : sensorError
        ? isOff
          ? features.cool
            ? words.dialErrorOffAll
            : words.dialErrorOff
          : doing === "heating"
            ? words.dialErrorHeating(aim)
            : doing === "cooling"
              ? words.dialErrorCooling(aim)
              : keeping
                ? words.dialErrorKeeping(aim)
                : words.dialErrorIdle(aim)
        : now === null
          ? words.dialTargetOnly(doingWords(language, doing!, aim, keeping))
          : isOff
            ? features.cool
              ? words.dialOffAll(text(now))
              : words.dialOff(text(now))
            : doing === "heating"
              ? words.dialHeating(text(now), aim)
              : doing === "cooling"
                ? words.dialCooling(text(now), aim)
                : keeping
                  ? words.dialKeeping(text(now), aim)
                  : words.dialIdle(text(now), aim);
  const lower = stepped(-1);
  const raise = stepped(1);
  // What − and + say they leave, and the colour of what they move.
  const moves = auto ? chosen : side;
  const stepWords = (to: Draft | null, raising: boolean) => {
    if (auto && chosen === null) {
      const to_ = to as Range | null;
      const said = to_
        ? rangeText(language, unit, to_.heatTarget, to_.coolTarget)
        : range!;
      return raising ? words.raiseRange(said) : words.lowerRange(said);
    }
    const value = to?.[targetOf[moves!]] ?? valueOf(moves!);
    if (!auto)
      return raising ? words.raise(text(value)) : words.lower(text(value));
    return moves === "heat"
      ? raising
        ? words.raiseHeatBelow(text(value))
        : words.lowerHeatBelow(text(value))
      : raising
        ? words.raiseCoolAbove(text(value))
        : words.lowerCoolAbove(text(value));
  };
  const stepVariant =
    moves === null ? "ring" : moves === "heat" ? "ring-ember" : "ring-sky";
  const nowPoint = now === null ? null : pointAt(ringRange, now);
  const big =
    showsNew || now === null ? (auto ? valueOf("heat") : target) : now;
  const glow =
    action === "heating" ? "ember" : action === "cooling" ? "sky" : null;

  // The ring's traces: what is left of it faint, then each side's way.
  const traces: { d: string; className: string }[] = [];
  if (!traced) {
    traces.push({
      d: arc(ringRange, ringRange.min, ringRange.max),
      className: "stroke-white/12",
    });
  } else if (auto) {
    const heat = valueOf("heat");
    const cool = valueOf("cool");
    traces.push(
      {
        d: arc(ringRange, ringRange.min, ringRange.max),
        className: "stroke-white/12",
      },
      { d: arc(ringRange, heat, cool), className: "stroke-white/34" },
    );
    if (action === "heating" && now !== null && now < heat) {
      traces.push(
        { d: arc(ringRange, ringRange.min, now), className: ember.faint },
        { d: arc(ringRange, now, heat), className: ember.stroke },
      );
    }
    if (action === "cooling" && now !== null && now > cool) {
      traces.push(
        { d: arc(ringRange, cool, now), className: sky.stroke },
        { d: arc(ringRange, now, ringRange.max), className: sky.faint },
      );
    }
  } else if (side === "heat") {
    const reach = now === null ? target : Math.min(now, target);
    traces.push(
      {
        d: arc(ringRange, target, ringRange.max),
        className: "stroke-white/12",
      },
      { d: arc(ringRange, ringRange.min, reach), className: ember.faint },
    );
    if (reach < target) {
      traces.push({
        d: arc(ringRange, reach, target),
        className: ember.stroke,
      });
    }
  } else {
    const reach = now === null ? target : Math.max(now, target);
    traces.push(
      {
        d: arc(ringRange, ringRange.min, target),
        className: "stroke-white/12",
      },
      { d: arc(ringRange, reach, ringRange.max), className: sky.faint },
    );
    if (reach > target) {
      traces.push({ d: arc(ringRange, target, reach), className: sky.stroke });
    }
  }

  // A knob a finger or the mouse drags, and a slider for a screen reader.
  const knob = (knobSide: ThermostatSide) => {
    const value = valueOf(knobSide);
    const at = pointAt(ringRange, value);
    const sideRange = rangeOf(features, knobSide);
    // A failure shakes the knob chosen, or the one there is.
    const shakes = knobSide === (auto ? (chosen ?? "heat") : side);
    const name = auto
      ? knobSide === "heat"
        ? words.heatBelow
        : words.coolAbove
      : words.target;
    const valueText = !auto
      ? spoken
      : now === null
        ? knobSide === "heat"
          ? words.heatBelowTarget(text(value))
          : words.coolAboveTarget(text(value))
        : knobSide === "heat"
          ? words.dialHeatBelow(text(now), text(value))
          : words.dialCoolAbove(text(now), text(value));
    return (
      <div
        key={knobSide}
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={sideRange.min}
        aria-valuemax={sideRange.max}
        aria-valuenow={value}
        aria-valuetext={valueText}
        onKeyDown={onKeyDown(knobSide)}
        ref={shakes ? failed.surface : undefined}
        style={{ left: at.x - 22, top: at.y - 22 }}
        className="absolute grid size-11 cursor-grab touch-none place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        {...drag(knobSide)}
      >
        {/* The knob, here so that a failure shakes it. */}
        <span
          aria-hidden="true"
          className={`relative size-7 rounded-full border-4 bg-white ${colourOf(knobSide).border}`}
        >
          <span
            ref={shakes ? failed.wash : undefined}
            className="absolute -inset-1 rounded-full bg-(--danger) opacity-0"
          />
        </span>
      </div>
    );
  };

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
        {glow && (
          <div
            aria-hidden="true"
            data-glow={glow}
            className="pointer-events-none absolute -inset-10 data-[glow=ember]:bg-[radial-gradient(closest-side,--alpha(var(--ember)/20%),--alpha(var(--ember)/7%)_55%,transparent)] data-[glow=sky]:bg-[radial-gradient(closest-side,--alpha(var(--sky-on-carbon)/20%),--alpha(var(--sky-on-carbon)/7%)_55%,transparent)]"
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
          {traces.map((trace) => (
            <path key={`${trace.className}${trace.d}`} {...trace} />
          ))}
          {traced && nowPoint && (
            <circle
              cx={nowPoint.x}
              cy={nowPoint.y}
              r={3.5}
              strokeWidth={0}
              className="fill-black/70"
            />
          )}
          {/* What a finger or the mouse drags: the whole ring. */}
          {canSet && (
            <path
              d={arc(ringRange, ringRange.min, ringRange.max)}
              strokeWidth={44}
              stroke="transparent"
              pointerEvents="stroke"
              className="cursor-grab touch-none data-dragging:cursor-grabbing"
              data-dragging={dragging ? "" : undefined}
              {...drag()}
            />
          )}
        </svg>
        {canSet && sides.map(knob)}
        <div
          role="status"
          aria-label={spoken}
          style={{ top: auto ? middleTop - autoLift : middleTop }}
          className="pointer-events-none absolute inset-x-[50px] flex flex-col items-center gap-1 text-center"
        >
          <span
            data-action={showsNew ? undefined : (action ?? undefined)}
            className="min-h-5 text-[15px] leading-5 font-medium text-(--silver) data-[action=cooling]:text-(--sky-on-carbon) data-[action=heating]:text-(--ember-on-carbon)"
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
          {state && !auto && now !== null && (
            <span
              data-action={showsNew || action === null ? undefined : action}
              data-faint={isOff || props.offline ? "" : undefined}
              className="inline-flex items-center gap-1.5 text-[15px] leading-5 font-medium text-(--silver) data-faint:text-white/40 data-[action=cooling]:text-(--sky-on-carbon) data-[action=heating]:text-(--ember-on-carbon)"
            >
              {showsNew ? (
                <icons.Thermometer aria-hidden="true" className="size-4" />
              ) : (
                <SideIcon side={side} />
              )}
              {showsNew ? text(now) : text(target)}
            </span>
          )}
          {state && sensorError && !auto && (
            <span className="text-[15px] leading-5 font-medium text-(--silver)">
              {tileWords[language].sensorError}
            </span>
          )}
        </div>
        {state && auto && (
          <div
            style={{ top: targetsTop }}
            className="absolute inset-x-0 flex justify-center gap-1.5"
          >
            {(["heat", "cool"] as const).map((each) => (
              <Button
                key={each}
                variant={each === "heat" ? "target-ember" : "target-sky"}
                size="target"
                aria-pressed={chosen === each}
                aria-label={
                  each === "heat"
                    ? words.heatBelowTarget(text(valueOf(each)))
                    : words.coolAboveTarget(text(valueOf(each)))
                }
                data-faded={chosen !== null && chosen !== each ? "" : undefined}
                disabled={!canSet}
                onClick={() => setChosen(chosen === each ? null : each)}
              >
                <SideIcon side={each} />
                {text(valueOf(each))}
              </Button>
            ))}
          </div>
        )}
        <Button
          variant={stepVariant}
          size="round"
          aria-label={stepWords(lower, false)}
          disabled={!canSet || !changes(lower)}
          onClick={() => {
            const to = stepped(-1);
            if (changes(to)) change(to!);
          }}
          className="absolute top-[232px] left-[91px]"
        >
          <icons.Minus aria-hidden="true" strokeWidth={1.75} />
        </Button>
        <Button
          variant={stepVariant}
          size="round"
          aria-label={stepWords(raise, true)}
          disabled={!canSet || !changes(raise)}
          onClick={() => {
            const to = stepped(1);
            if (changes(to)) change(to!);
          }}
          className="absolute top-[232px] left-[161px]"
        >
          <icons.Plus aria-hidden="true" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}
