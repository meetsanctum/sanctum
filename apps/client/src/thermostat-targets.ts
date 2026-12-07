import type {
  ThermostatFeatures,
  ThermostatRange,
  ThermostatSide,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { thermostat as thermostatKind } from "@meetsanctum/app-sdk";

import { dialSideOf, snapTarget } from "./thermostat";

// What a thermostat's dial sets, apart from how it draws: one side's target
// in heat or cool, or in auto both, kept at least the device's gap apart. A
// target moved into the gap pushes the other along, and the dial sends both,
// as a device with a gap would move the other itself. Where the other can't
// go any further, the one moved stops short of it.

/** What a dial sets: one side's target, or in auto both. */
export type DialMode = ThermostatSide | "auto";

/**
 * The side a temperature field of a step sets, by its name, as the
 * thermostat's state names its targets: coolTarget's is cooling's, and
 * heatTarget's and a heating step's target heating's.
 */
export const sideOfField = (name: string): ThermostatSide =>
  name === "coolTarget" ? "cool" : "heat";

/** Both targets, as auto keeps them. */
export type Range = { heatTarget: number; coolTarget: number };

/**
 * What a dial sets now: both targets in auto, where it has both sides;
 * otherwise the side it works towards (dialSideOf).
 */
export function dialModeOf(
  features: ThermostatFeatures,
  state: ThermostatState | null,
): DialMode {
  return state?.mode === "auto" && features.heat && features.cool
    ? "auto"
    : dialSideOf(features, state);
}

// Within a tolerance well under any step, so a target converted from
// Fahrenheit still counts as the gap.
const tolerance = (range: ThermostatRange) => range.step / 1_000;

/** The nearest target a side takes at or above a value, or its highest. */
function atLeast(range: ThermostatRange, value: number) {
  const near = snapTarget(range, value);
  return near >= value - tolerance(range)
    ? near
    : snapTarget(range, near + range.step);
}

/** The nearest target a side takes at or below a value, or its lowest. */
function atMost(range: ThermostatRange, value: number) {
  const near = snapTarget(range, value);
  return near <= value + tolerance(range)
    ? near
    : snapTarget(range, near - range.step);
}

/**
 * One target moved to a value on its side's steps, the other pushed along
 * where they would come closer than the gap, and the one moved held back
 * where the other can't go any further.
 */
export function moveSide(
  features: ThermostatFeatures,
  range: Range,
  side: ThermostatSide,
  value: number,
): Range {
  const heat = features.heat!;
  const cool = features.cool!;
  const gap = features.gap ?? 0;
  if (side === "heat") {
    const heatTarget = Math.min(
      snapTarget(heat, value),
      atMost(heat, snapTarget(cool, cool.max) - gap),
    );
    return {
      heatTarget,
      coolTarget:
        range.coolTarget - heatTarget >= gap - tolerance(cool)
          ? range.coolTarget
          : atLeast(cool, heatTarget + gap),
    };
  }
  const coolTarget = Math.max(
    snapTarget(cool, value),
    atLeast(cool, heat.min + gap),
  );
  return {
    coolTarget,
    heatTarget:
      coolTarget - range.heatTarget >= gap - tolerance(heat)
        ? range.heatTarget
        : atMost(heat, coolTarget - gap),
  };
}

/**
 * Both targets a number of steps up or down, each by its own side's step,
 * or null where either would leave its range or they would violate the gap.
 */
export function moveBoth(
  features: ThermostatFeatures,
  range: Range,
  steps: number,
): Range | null {
  const heat = features.heat!;
  const cool = features.cool!;
  const heatTarget = snapTarget(heat, range.heatTarget + steps * heat.step);
  const coolTarget = snapTarget(cool, range.coolTarget + steps * cool.step);
  const moved = (side: ThermostatRange, from: number, to: number) =>
    Math.abs(to - from - steps * side.step) < tolerance(side);
  return moved(heat, range.heatTarget, heatTarget) &&
    moved(cool, range.coolTarget, coolTarget) &&
    thermostatKind.supports(features, { heatTarget, coolTarget })
    ? { heatTarget, coolTarget }
    : null;
}
