import { targetOf, usesSide, type ThermostatRange } from "@meetsanctum/app-sdk";
import {
  Button,
  formatLightLevel,
  Input,
  ToggleGroup,
  ToggleGroupItem,
  useWords,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { Flame, Minus, Plus, Snowflake, Sun, Volume2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  degreesText,
  dialSideOf,
  isThermostat,
  rangeOf,
  snapTarget,
} from "../thermostat";
import { moveSide, sideOfField } from "../thermostat-targets";
import type { FieldContext, Home } from "./fields";
import {
  formatLux,
  formatMinutes,
  formatPercent,
  type FieldSchema,
} from "./sentences";
import { automationsWords } from "./words";

// The controls for fields that are numbers: how long, how loud, how bright
// and how warm, each with its unit and its usual values, and what the
// node's device or place is at now.

// What is chosen takes the ink, like every active control.
export const onLook =
  "data-[state=on]:bg-foreground data-[state=on]:text-background data-[state=on]:hover:bg-foreground/90 data-[state=on]:hover:text-background";

// What a node's place is, from its config: a room, a floor, a zone or the
// whole home.
function placeIn(config: Record<string, unknown>) {
  return Object.values(config).find(
    (
      value,
    ): value is { kind: "room" | "floor" | "zone" | "home"; id?: string } =>
      typeof value === "object" &&
      value !== null &&
      ["room", "floor", "zone", "home"].includes(
        (value as { kind?: unknown }).kind as string,
      ),
  );
}

/**
 * A place's light level now, as the core's light-level condition reads it:
 * the highest any of its light sensors that answer reads, in lux, or null
 * when none does.
 */
export function lightLevelIn(
  home: Home,
  place: { kind: string; id?: string },
): number | null {
  const rooms =
    place.kind === "home"
      ? null
      : place.kind === "room"
        ? new Set([place.id])
        : place.kind === "floor"
          ? new Set(
              home.places?.rooms
                .filter((room) => room.floorId === place.id)
                .map((room) => room.id),
            )
          : new Set(
              home.places?.zones.find((zone) => zone.id === place.id)?.roomIds,
            );
  const levels = home.devices
    .filter(
      (device) =>
        device.availability !== "offline" &&
        (!rooms || (device.roomId !== null && rooms.has(device.roomId))),
    )
    .flatMap((device) =>
      device.capabilities.flatMap((capability) =>
        capability.kind === "sensor" &&
        capability.features.measures === "illuminance" &&
        capability.observed
          ? [capability.observed.value]
          : [],
      ),
    );
  return levels.length > 0 ? Math.max(...levels) : null;
}

// What a place is called at the start of a sentence: "Office", "The whole home".
function placeName(
  home: Home,
  place: { kind: string; id?: string },
  wholeHome: string,
) {
  if (place.kind === "home") return wholeHome;
  const list =
    place.kind === "room"
      ? home.places?.rooms
      : place.kind === "floor"
        ? home.places?.floors
        : home.places?.zones;
  return list?.find((each) => each.id === place.id)?.name;
}

// A number typed or picked from its usual values, such as minutes or a
// light level, with its unit beside it. It is applied once it is a number
// within the field's range.
function NumberChoice(props: {
  label: string;
  unit: string;
  value: number | undefined;
  minimum: number;
  maximum: number;
  whole: boolean;
  chips: { value: number; label: string }[];
  onChange(value: number): void;
  children?: ReactNode;
}) {
  const { words } = useWords(automationsWords);
  const [text, setText] = useState(
    props.value === undefined ? "" : String(props.value),
  );
  useEffect(() => {
    setText((current) =>
      props.value === undefined || Number(current) === props.value
        ? current
        : String(props.value),
    );
  }, [props.value]);
  const number = Number(text);
  const valid =
    text.trim() !== "" &&
    Number.isFinite(number) &&
    number >= props.minimum &&
    number <= props.maximum &&
    (!props.whole || Number.isInteger(number));
  return (
    <div className="flex flex-col gap-3">
      <label className="relative flex items-center">
        <Input
          type="number"
          inputMode={props.whole ? "numeric" : "decimal"}
          aria-label={props.label}
          aria-invalid={text.trim() !== "" && !valid}
          min={props.minimum}
          max={props.maximum}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            const next = Number(event.target.value);
            if (
              event.target.value.trim() !== "" &&
              Number.isFinite(next) &&
              next >= props.minimum &&
              next <= props.maximum &&
              (!props.whole || Number.isInteger(next))
            ) {
              props.onChange(next);
            }
          }}
          className={cn(
            "tabular-nums",
            props.unit.length > 2 ? "pe-20" : "pe-9",
          )}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute end-3 text-[15px] text-muted-foreground"
        >
          {props.unit}
        </span>
      </label>
      <ToggleGroup
        type="single"
        aria-label={words.usual(props.label)}
        variant="outline"
        spacing={1.5}
        value={props.value === undefined ? "" : String(props.value)}
        onValueChange={(value: string) => {
          if (!value) return;
          setText(value);
          props.onChange(Number(value));
        }}
        className="flex-wrap"
      >
        {props.chips.map((chip) => (
          <ToggleGroupItem
            key={chip.value}
            value={String(chip.value)}
            size="sm"
            className={cn(
              "rounded-sm border-border px-2.5 text-[13px] shadow-none data-[state=on]:border-foreground",
              onLook,
            )}
          >
            {chip.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {props.children}
    </div>
  );
}

const minuteChips = [2, 5, 10, 15, 30, 60];
const luxChips = [5, 10, 30, 50, 100];
const percentChips = [10, 20, 30, 50, 75];

// The level a node's device is at now, such as a player's volume, with the
// device's name; none while it says no level.
function levelIn(
  home: Home,
  config: Record<string, unknown>,
  field: string,
): { name: string; level: number } | undefined {
  const device = home.devices.find((each) => each.id === config.device);
  const part = device?.capabilities.find(
    (each) => each.id === config.capability,
  );
  const level = (part?.state as Record<string, unknown> | undefined)?.[field];
  return device && typeof level === "number"
    ? { name: device.name, level }
    : undefined;
}

const numberOr = (value: unknown, fallback: number) =>
  typeof value === "number" ? value : fallback;

type NumberFieldProps = {
  field: FieldSchema;
  value: unknown;
  onChange(value: unknown): void;
};

export function MinutesControl(props: NumberFieldProps) {
  const { language, words } = useWords(automationsWords);
  return (
    <NumberChoice
      label={String(props.field.title ?? words.minutes)}
      unit={words.minutesUnit}
      value={typeof props.value === "number" ? props.value : undefined}
      minimum={numberOr(props.field.minimum, 1)}
      maximum={numberOr(props.field.maximum, 240)}
      whole
      chips={minuteChips.map((value) => ({
        value,
        label: formatMinutes(language, value, "card"),
      }))}
      onChange={props.onChange}
    />
  );
}

export function PercentControl(
  props: NumberFieldProps & { name: string; context: FieldContext },
) {
  const { language, words } = useWords(automationsWords);
  // Where the node's device is now, beside the level to set it to.
  const now = levelIn(props.context.home, props.context.config, props.name);
  return (
    <NumberChoice
      label={String(props.field.title ?? words.level)}
      unit="%"
      value={typeof props.value === "number" ? props.value : undefined}
      minimum={numberOr(props.field.minimum, 0)}
      maximum={numberOr(props.field.maximum, 100)}
      whole
      chips={percentChips.map((value) => ({
        value,
        label: formatPercent(language, value),
      }))}
      onChange={props.onChange}
    >
      {now && (
        <p className="m-0 flex items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
          <Volume2 aria-hidden="true" className="size-3.5 shrink-0" />
          {words.levelNow(now.name, formatPercent(language, now.level))}
        </p>
      )}
    </NumberChoice>
  );
}

export function LuxControl(
  props: NumberFieldProps & { context: FieldContext },
) {
  const { language, words } = useWords(automationsWords);
  const { home } = props.context;
  // What the node's place reads now, beside the level to compare it with.
  const place = placeIn(props.context.config);
  const level = place ? lightLevelIn(home, place) : null;
  const name = place && placeName(home, place, words.wholeHomeFirst);
  return (
    <NumberChoice
      label={String(props.field.title ?? words.lightLevel)}
      unit="lx"
      value={typeof props.value === "number" ? props.value : undefined}
      minimum={numberOr(props.field.minimum, 0)}
      maximum={numberOr(props.field.maximum, 200_000)}
      whole={false}
      chips={luxChips.map((value) => ({
        value,
        label: formatLux(language, value),
      }))}
      onChange={props.onChange}
    >
      {level !== null && name && (
        <p className="m-0 flex items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
          <Sun aria-hidden="true" className="size-3.5 shrink-0" />
          {words.readsNow(name, formatLightLevel(level, language))}
        </p>
      )}
    </NumberChoice>
  );
}

// The targets most homes heat and cool to, in each unit's whole degrees.
const fromFahrenheit = (value: number) => ((value - 32) * 5) / 9;
const usualTargets = {
  heat: {
    celsius: [18, 19, 20, 21, 22],
    fahrenheit: [64, 66, 68, 70, 72].map(fromFahrenheit),
  },
  cool: {
    celsius: [22, 23, 24, 25, 26],
    fahrenheit: [72, 74, 76, 78, 80].map(fromFahrenheit),
  },
};
// The targets a thermostat takes before one is chosen.
const anyRange: ThermostatRange = { min: 5, max: 30, step: 0.5 };

// The node's thermostat, with its name.
function thermostatIn(home: Home, config: Record<string, unknown>) {
  const device = home.devices.find((each) => each.id === config.device);
  const part = device?.capabilities.find(
    (each) => each.id === config.capability,
  );
  return device && part && isThermostat(part)
    ? { name: device.name, thermostat: part }
    : undefined;
}

/**
 * A node's config with one of a range's targets changed: the other pushed
 * along where the two would come closer than its thermostat's gap, as the
 * dial pushes it. Other configs are left as they are.
 */
export function withRangeKept(
  home: Home,
  config: Record<string, unknown>,
  name: string,
) {
  const features = thermostatIn(home, config)?.thermostat.features;
  const { heatTarget, coolTarget } = config;
  if (
    (name !== "heatTarget" && name !== "coolTarget") ||
    typeof heatTarget !== "number" ||
    typeof coolTarget !== "number" ||
    !features?.heat ||
    !features.cool
  ) {
    return config;
  }
  const side = sideOfField(name);
  const kept = moveSide(
    features,
    { heatTarget, coolTarget },
    side,
    side === "heat" ? heatTarget : coolTarget,
  );
  return kept.heatTarget === heatTarget && kept.coolTarget === coolTarget
    ? config
    : { ...config, ...kept };
}

/**
 * A temperature to heat or cool to, in the home's unit, by the side its
 * field's name says (sideOfField): − and + by its thermostat's own steps
 * for that side, and the usual ones, each moved onto those steps, so a step
 * never asks for a target its device doesn't take, as a typed one could in
 * Fahrenheit. Beside the other side's target, as a range's are, one moved
 * closer than the device's gap pushes the other along (withRangeKept), as
 * far as the other's range lets it, which its own range allows for. Before
 * a thermostat is chosen, half degrees from 5° to 30°, at or below the
 * cooling target, at or above the heating one.
 */
export function TemperatureControl(
  props: NumberFieldProps & { name: string; context: FieldContext },
) {
  const { language, words } = useWords(automationsWords);
  const unit = props.context.home.places?.home.temperatureUnit ?? "celsius";
  const node = thermostatIn(props.context.home, props.context.config);
  const side = sideOfField(props.name);
  const features = node?.thermostat.features;
  const range = features ? rangeOf(features, side) : anyRange;
  const value = typeof props.value === "number" ? props.value : undefined;
  const text = (celsius: number) => degreesText(language, unit, celsius);
  // The other side's target, where the step sets both.
  const other =
    props.context.config[side === "heat" ? "coolTarget" : "heatTarget"];
  // A device's own range leaves the other room to be pushed (rangeOf);
  // before one is chosen, the two stay in order.
  const tolerance = range.step / 1_000;
  const fits = (target: number) =>
    features !== undefined ||
    typeof other !== "number" ||
    (side === "heat" ? other - target : target - other) >= -tolerance;
  const lower =
    value === undefined ? undefined : snapTarget(range, value - range.step);
  const raise =
    value === undefined ? undefined : snapTarget(range, value + range.step);
  const usual = [
    ...new Set(
      usualTargets[side][unit].map((target) => snapTarget(range, target)),
    ),
  ].filter(fits);
  const label = String(props.field.title ?? words.choose.temperature);
  // What it is set to now: this side's target where its mode uses it, else
  // the one it works towards.
  const now = node?.thermostat.state;
  const nowSide =
    now && features
      ? usesSide(now.mode, side)
        ? side
        : dialSideOf(features, now)
      : side;
  const nowTarget = now?.[targetOf[nowSide]] ?? null;
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={label} className="flex items-center gap-3">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={
            lower === undefined ? undefined : words.lowerTo(text(lower))
          }
          disabled={lower === undefined || lower === value || !fits(lower)}
          onClick={() => lower !== undefined && props.onChange(lower)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <output
          aria-live="polite"
          className="min-w-16 text-center text-[17px] leading-6 font-medium tabular-nums"
        >
          {value === undefined ? words.choose.temperature : text(value)}
        </output>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={
            raise === undefined ? undefined : words.raiseTo(text(raise))
          }
          disabled={raise === undefined || raise === value || !fits(raise)}
          onClick={() => raise !== undefined && props.onChange(raise)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      <ToggleGroup
        type="single"
        aria-label={words.usual(label)}
        variant="outline"
        spacing={1.5}
        value={value === undefined ? "" : String(value)}
        onValueChange={(chosen: string) => {
          if (chosen) props.onChange(Number(chosen));
        }}
        className="flex-wrap"
      >
        {usual.map((target) => (
          <ToggleGroupItem
            key={target}
            value={String(target)}
            size="sm"
            className={cn(
              "rounded-sm border-border px-2.5 text-[13px] shadow-none data-[state=on]:border-foreground",
              onLook,
            )}
          >
            {text(target)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {node && nowTarget !== null && (
        <p className="m-0 flex items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
          {nowSide === "cool" ? (
            <Snowflake aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <Flame aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          {words.setToNow(node.name, text(nowTarget))}
        </p>
      )}
    </div>
  );
}
