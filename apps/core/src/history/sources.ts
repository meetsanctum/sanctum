import {
  historyFields,
  thermostatState,
  type CapabilityKind,
} from "@meetsanctum/app-sdk";

// The state fields a kind's history comes from, where they are not its
// history fields themselves: a media player's `playing` is whether its
// activity is playing. History keeps only these of a media player, so it
// knows when it played and was on, never what it played or how loud.
const sources: Partial<Record<CapabilityKind, readonly string[]>> = {
  media: ["on", "activity"],
};

// The state fields whose change moves a capability's changedAt, where they
// are not those its history comes from: a thermostat changes when its mode
// or a target is set, or it starts or stops heating or cooling, not with
// each tick of the temperature it goes by, which history still keeps.
const changes: Partial<Record<CapabilityKind, readonly string[]>> = {
  thermostat: ["mode", "heatTarget", "coolTarget", "action"],
};

/**
 * The state fields whose change is a change in what a capability says
 * (CapabilityInfo.changedAt).
 */
export function changedStateFieldsOf(kind: CapabilityKind): readonly string[] {
  return changes[kind] ?? sources[kind] ?? historyFields[kind];
}

/** What history keeps of a reported state. */
export function recordedState(
  kind: CapabilityKind,
  state: Record<string, unknown> | null,
): Record<string, unknown> | null {
  const fields = sources[kind];
  if (!fields || !state) return state;
  return Object.fromEntries(
    fields.flatMap((field) =>
      field in state ? [[field, state[field]] as const] : [],
    ),
  );
}

/**
 * Whether a recorded state is in its kind's shape. A thermostat's from
 * before cooling and auto is not: its fields mean something else now, so
 * its history starts with the first state in the shape it has.
 */
export function inCurrentShape(
  kind: CapabilityKind,
  state: Record<string, unknown> | null,
): boolean {
  return (
    state === null ||
    kind !== "thermostat" ||
    thermostatState.safeParse(state).success
  );
}
