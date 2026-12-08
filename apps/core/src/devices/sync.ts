import {
  capabilityOf,
  light,
  sameThermostatTarget,
  thermostatModes,
  type CapabilityKind,
  type LightCommand,
  type SyncStatus,
  type ThermostatFeatures,
  type ThermostatMode,
} from "@meetsanctum/app-sdk";

// Desired and observed state, and how they are reconciled. A command
// records the fields it asks for as `desired` and waits for the device to
// confirm them in a report; what clients show is the reported state with
// what is desired applied. A look asked of a light that is off is kept
// as `held`.
//
// Commands go out in order, but a device can still report the state it was
// in before an earlier one: Zigbee2MQTT publishes a light's previous state
// before the new one for every command. A pending command therefore awaits
// the power or thermostat mode changes of earlier commands still on their
// way. Until the device has shown them, its reports confirm nothing.

type State = Record<string, unknown>;

export type CapabilitySync = {
  kind: CapabilityKind;
  features: State;
  observed: State | null;
  desired: State | null;
  sync: SyncStatus;
  // While pending: the power or mode of earlier commands, in order, that
  // the device has yet to show before this command's.
  awaiting?: (boolean | ThermostatMode)[] | null;
};

export type Settled = Pick<CapabilitySync, "desired" | "sync" | "awaiting">;

/** A command, ready to go: what it asks for, and what the driver gets, if anything yet. */
export type Prepared = Settled & { send: State | null };

// How long a device has to confirm a command.
export const confirmMs = 6_000;

// A light's appearance: what it keeps while off, and what a light that is
// off does not take.
const appearance = new Set([
  "brightness",
  "colorMode",
  "colorTemperature",
  "hue",
  "saturation",
]);

const isAppearance = (desired: State) =>
  Object.keys(desired).every((field) => appearance.has(field));

// Only a light that can dim has a brightness to remember.
const dims = (capability: CapabilitySync) =>
  capability.kind === "light" && capability.features.brightness === true;

// The brightness a light comes back at: the one last asked of it, or the one
// it last had while on. Reports keep only what it showed, so a command that
// fails leaves nothing behind. A light that was at 1% comes back at 1%: every
// brightness change goes through the core, so 1% was asked for or a remote's
// dim stopped there, and a dim never ends in off.
function rememberedBrightness(
  capability: CapabilitySync,
  from = [capability.desired, capability.observed],
) {
  if (!dims(capability)) {
    return undefined;
  }
  for (const state of from) {
    const brightness = state?.brightness;
    if (typeof brightness === "number" && brightness > 0) {
      return brightness;
    }
  }
  return undefined;
}

/**
 * A report as the core keeps it. A light that is off keeps showing the
 * brightness it comes back at, whatever it reports: many lights report their
 * lowest level once off, and a plain "on" would bring them back almost dark.
 * A light that is on is never at 0, keeps its brightness when a report
 * leaves it out, and keeps it while fading out.
 */
export function observe(capability: CapabilitySync, reported: State): State {
  if (!dims(capability)) {
    return reported;
  }
  const { on, brightness } = reported;
  const shown = rememberedBrightness(capability, [capability.observed]);
  if (on === false) {
    const fallback =
      typeof brightness === "number" && brightness > 1 ? brightness : 100;
    return { ...reported, brightness: shown ?? fallback };
  }
  // An "off" on its way may fade the light down first: the levels it
  // passes through are not what it comes back at.
  // An earlier off can fade too; only an awaited on needs its new level.
  if (
    capability.sync === "pending" &&
    capability.desired?.on === false &&
    capability.awaiting?.[0] !== true &&
    shown !== undefined
  ) {
    return { ...reported, brightness: shown };
  }
  if (brightness === 0) {
    return { ...reported, brightness: shown ?? 100 };
  }
  if (brightness === undefined) {
    // Such a report confirms a brightness still asked for (confirms()).
    const kept = rememberedBrightness(capability, [
      capability.sync === "pending" ? capability.desired : null,
      capability.observed,
    ]);
    return kept === undefined ? reported : { ...reported, brightness: kept };
  }
  return reported;
}

/** What to show: the reported state with what is pending or held applied, while that makes a whole state. */
export function shownState(capability: CapabilitySync): State | null {
  if (!capability.desired) {
    return capability.observed;
  }
  const merged = { ...capability.observed, ...capability.desired };
  return capabilityOf(capability.kind).state.safeParse(merged).success
    ? merged
    : capability.observed;
}

/** Whether a reported field matches what was set, at the report's precision. */
export function matchesField(
  observed: State,
  desired: State,
  field: string,
  targetStep?: number,
) {
  const reported = observed[field];
  const asked = desired[field];
  if (reported === asked) return true;
  if (typeof reported !== "number" || typeof asked !== "number") {
    return false;
  }
  if (targetStep !== undefined) {
    return sameThermostatTarget(targetStep, reported, asked);
  }
  if (field !== "hue" && field !== "saturation") return false;
  // At zero saturation the light has no hue. Some drivers report colour in
  // whole degrees and percentages, and hue wraps around at 360 degrees.
  if (
    field === "hue" &&
    observed.saturation === 0 &&
    typeof desired.saturation === "number" &&
    desired.saturation <= 0.5
  ) {
    return true;
  }
  const difference = Math.abs(reported - asked);
  const distance =
    field === "hue" ? Math.min(difference, 360 - difference) : difference;
  return distance === 0 || (Number.isInteger(reported) && distance <= 0.5);
}

/**
 * Whether a report confirms what was asked. A field the device does not
 * report cannot be confirmed, so it does not hold the rest back, unless
 * `reported` asks for every field to be there.
 */
export function confirms(
  observed: State,
  desired: State,
  options: {
    reported?: boolean;
    // Each thermostat target's step, by its field, at which a report
    // matches it.
    targetSteps?: Partial<Record<string, number>>;
  } = {},
) {
  return Object.keys(desired).every((field) =>
    field in observed
      ? matchesField(observed, desired, field, options.targetSteps?.[field])
      : !options.reported,
  );
}

function thermostatTargetSteps(features: unknown) {
  const { heat, cool } = features as ThermostatFeatures;
  return { heatTarget: heat?.step, coolTarget: cool?.step };
}

/** Whether a device's report confirms a command for this capability. */
export function confirmsCommand(
  capability: Pick<CapabilitySync, "kind" | "features">,
  observed: State,
  desired: State,
) {
  const { kind, features } = capability;
  // Playback, wake-word and temperature updates can omit fields a command
  // asked for, so those kinds confirm only by fields their report says.
  return confirms(observed, desired, {
    reported: kind === "media" || kind === "audio" || kind === "thermostat",
    targetSteps:
      kind === "thermostat" ? thermostatTargetSteps(features) : undefined,
  });
}

/**
 * Prepares a command, already checked against its kind's schema, for a
 * capability. `whileOn` is the condition its caller sent it with, which
 * Devices has checked against what the capability shows.
 */
export function prepare(
  capability: CapabilitySync,
  command: State,
  whileOn?: boolean,
): Prepared {
  const prepared: Prepared =
    capability.kind === "light"
      ? prepareLight(capability, command as LightCommand, whileOn)
      : {
          desired: capabilityOf(capability.kind).desired(command) as State,
          sync: "pending",
          send: command,
        };
  return prepared.sync === "pending"
    ? { ...prepared, awaiting: awaitingBefore(capability, prepared.desired) }
    : prepared;
}

const orderedField = (kind: CapabilityKind) =>
  kind === "thermostat" ? "mode" : "on";

// An on or off, or any of a thermostat's modes.
const isOrdered = (value: unknown): value is boolean | ThermostatMode =>
  typeof value === "boolean" ||
  (thermostatModes as readonly unknown[]).includes(value);

// The transitions a command awaits: those its pending predecessor awaited,
// then that one's own. A command only adds a transition if it changes the
// state. The last transition can also confirm the new command if they agree.
function awaitingBefore(capability: CapabilitySync, desired: State | null) {
  if (capability.sync !== "pending") {
    return undefined;
  }
  const awaiting = [...(capability.awaiting ?? [])];
  const field = orderedField(capability.kind);
  const previous = capability.desired?.[field];
  if (
    isOrdered(previous) &&
    previous !== (awaiting.at(-1) ?? capability.observed?.[field])
  ) {
    awaiting.push(previous);
  }
  if (awaiting.at(-1) === desired?.[field]) {
    awaiting.pop();
  }
  return awaiting.length > 0 ? awaiting : undefined;
}

// A colour replaces a colour temperature and the other way round.
function withAppearance(held: State, asked: State): State {
  const kept = { ...held };
  if (asked.colorMode === "temperature") {
    delete kept.hue;
    delete kept.saturation;
  }
  if (asked.colorMode === "color") {
    delete kept.colorTemperature;
  }
  return { ...kept, ...asked };
}

function prepareLight(
  capability: CapabilitySync,
  input: LightCommand,
  whileOn?: boolean,
): Prepared {
  const command = { ...input };
  // Dimming to nothing turns a light off; dimming it up turns it on.
  if (command.brightness === 0) {
    delete command.brightness;
    command.on = false;
  } else if (command.brightness !== undefined && command.on === undefined) {
    command.on = true;
  }
  const asked = light.desired(command);
  const isTurningOff =
    capability.sync === "pending" && capability.desired?.on === false;
  // The look requested by an off is already reserved for the next on,
  // even while its report is still on the way.
  const held =
    (capability.sync === "held" || isTurningOff) && capability.desired
      ? capability.desired
      : {};
  // A light whose state is unknown takes the command.
  const isOff = shownState(capability)?.on === false;
  // A colour for a light that is off waits until it turns on.
  if (command.on === undefined && isOff) {
    return {
      desired: withAppearance(held, asked),
      sync: isTurningOff ? "pending" : "held",
      send: null,
    };
  }
  // An off that holds only while the light is off switches nothing: it
  // says what the light comes back at, which waits as a colour asked of a
  // light that is off does, and nothing goes to the device. One that says
  // nothing more drops what was held. An off still on its way confirms it.
  if (command.on === false && whileOn === false && isOff) {
    if (isTurningOff) {
      return { desired: asked, sync: "pending", send: null };
    }
    return { ...settleOffLook(asked, capability.observed), send: null };
  }
  // Turning a light off drops what was held and leaves the rest as the
  // light last reported it, unless the command says what it comes back at:
  // that waits, held once the light reports off (reconcile()), and only the
  // "off" goes out.
  if (command.on === false) {
    const send: State = { on: false };
    if (command.transitionSeconds !== undefined) {
      send.transitionSeconds = command.transitionSeconds;
    }
    // Compare the look only when the off is confirmed: a previous
    // command may still report a different colour before then.
    return { desired: asked, sync: "pending", send };
  }
  // Turning it on brings what was held, and the brightness it comes back
  // at, unless the light reports it is on already: an "on" still on its way
  // may yet fail.
  const desired = command.on === true ? withAppearance(held, asked) : asked;
  if (
    command.on === true &&
    desired.brightness === undefined &&
    dims(capability) &&
    capability.observed?.on !== true
  ) {
    // A light reported off with nothing remembered comes back at 100.
    const brightness =
      rememberedBrightness(capability) ??
      (capability.observed ? 100 : undefined);
    if (brightness !== undefined) {
      desired.brightness = brightness;
    }
  }
  // The colour mode follows from the fields themselves.
  const send: State = { ...desired };
  delete send.colorMode;
  if (command.transitionSeconds !== undefined) {
    send.transitionSeconds = command.transitionSeconds;
  }
  return { desired, sync: "pending", send };
}

// Clear the next transition a command awaits once the device reports it.
function stillAwaiting(capability: CapabilitySync, observed: State) {
  const awaiting =
    capability.sync === "pending" ? (capability.awaiting ?? []) : [];
  const left =
    awaiting[0] === observed[orderedField(capability.kind)]
      ? awaiting.slice(1)
      : awaiting;
  return left.length > 0 ? left : undefined;
}

// Once a light is off, keep only a look it has yet to report in full.
function settleOffLook(desired: State, observed: State | null): Settled {
  const { on: _on, ...look } = desired;
  return Object.keys(look).length > 0 &&
    (!observed || !confirms(observed, look, { reported: true }))
    ? { desired: look, sync: "held" }
    : { desired: null, sync: "synced" };
}

/** A report from the device. */
export function reconcile(
  capability: CapabilitySync,
  observed: State,
): Settled {
  const { desired, sync } = capability;
  // A report from before an earlier command confirms nothing; one that
  // shows the last of them may already confirm this one.
  const awaiting = stillAwaiting(capability, observed);
  if (awaiting) {
    return { desired, sync, awaiting };
  }
  // A light that reports off confirms an "off", and holds what it said the
  // light comes back at, as for a colour asked of it while off.
  if (desired?.on === false && sync === "pending" && observed.on === false) {
    return settleOffLook(desired, observed);
  }
  if (
    desired &&
    sync === "pending" &&
    !confirmsCommand(capability, observed, desired)
  ) {
    return { desired, sync, awaiting };
  }
  // Held while the light stays off, until it reports the colour itself (a
  // light that is off rarely reports one at all); turned on some other way,
  // it shows what it reports.
  if (
    desired &&
    sync === "held" &&
    observed.on === false &&
    !confirms(observed, desired, { reported: true })
  ) {
    return { desired, sync };
  }
  return { desired: null, sync: "synced" };
}

/** The device did not confirm a command in time. */
export function settle(capability: CapabilitySync): Settled {
  const { desired, sync } = capability;
  if (sync !== "pending") {
    return { desired, sync };
  }
  // No report is from before an earlier command by now, so the last one
  // decides, even when the device never showed that command or its driver
  // reports only where a device ends.
  if (capability.awaiting?.length && capability.observed) {
    const settled = reconcile(
      { ...capability, awaiting: null },
      capability.observed,
    );
    if (settled.sync !== "pending") {
      return settled;
    }
  }
  if (
    capability.kind === "light" &&
    capability.observed?.on === false &&
    desired &&
    isAppearance(desired)
  ) {
    return { desired, sync: "held" };
  }
  return { desired: null, sync: "conflict" };
}
