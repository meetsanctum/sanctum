import {
  idleWatts,
  type CycleRule,
  type PowerState,
} from "@meetsanctum/app-sdk";

// What a plug draws, as its driver reports it, goes on at the pace a person
// reads it. A meter reports every change, to the hundredth of a watt, and a
// running washing machine's every second or two; each that went on would be
// a write, a row of history and a message to every screen, wall displays
// with slow processors among them, though no tile shows watts. So a reading
// goes on at once when it matters: the first, one after the plug read
// nothing or was offline, one that moves by a tenth and at least a watt, and
// one that crosses a cycle's lines or into or out of drawing nothing to
// speak of. Any other is
// held, and the latest held goes on once its window ends: a change of what
// it draws within 15 seconds, one of the energy it counted alone, or none,
// within a minute. Crossings go on at once so a cycle's waits follow what
// the machine draws, even just before a wait ends.

export const powerWindowMs = 15_000;
export const energyWindowMs = 60_000;
const step = 0.1;

/** A held reading of one of a driver's devices, as it was heard. */
export type HeldPower = {
  driver: string;
  key: string;
  device: string;
  capability: string;
  state: PowerState;
  heardAt: Date;
};

type Held = HeldPower & { dueAt: number };

// Whether a reading says something the last one that went on didn't.
function matters(before: PowerState, reading: PowerState, cycle?: CycleRule) {
  const moved = Math.abs(reading.power - before.power);
  return (
    (moved >= 1 && moved >= before.power * step) ||
    before.power <= idleWatts !== reading.power <= idleWatts ||
    (cycle !== undefined &&
      (before.power > cycle.startWatts !== reading.power > cycle.startWatts ||
        before.power < cycle.finishWatts !==
          reading.power < cycle.finishWatts)) ||
    // A counter that starts again, or starts or stops counting.
    (before.energy === undefined) !== (reading.energy === undefined) ||
    (reading.energy ?? 0) < (before.energy ?? 0)
  );
}

export function createPowerPacing(options: {
  now: () => Date;
  // Passes a held reading on once its window ends.
  pass: (held: HeldPower) => void;
}) {
  const { now } = options;
  // When each device's meter last had a reading go on, by the core's clock.
  const passedAt = new Map<string, number>();
  const held = new Map<string, Held>();
  const timers = new Map<string, NodeJS.Timeout>();
  const keyOf = (device: string, capability: string) =>
    `${device}/${capability}`;

  function stop(key: string) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  function schedule(key: string, dueAt: number) {
    stop(key);
    const timer = setTimeout(
      () => {
        timers.delete(key);
        const reading = held.get(key);
        if (!reading) return;
        held.delete(key);
        passedAt.set(key, now().getTime());
        options.pass(reading);
      },
      Math.max(0, dueAt - now().getTime()),
    );
    timer.unref();
    timers.set(key, timer);
  }

  return {
    /**
     * Whether a reading goes on now, given the one that went on last (null
     * when the plug read nothing or was offline since); one that doesn't is
     * held until its window ends, the latest in place of any before it.
     */
    goesOn(
      reading: HeldPower,
      before: PowerState | null,
      cycle?: CycleRule,
    ): boolean {
      const key = keyOf(reading.device, reading.capability);
      const at = now().getTime();
      const last = passedAt.get(key);
      const windowMs =
        before !== null && reading.state.power !== before.power
          ? powerWindowMs
          : energyWindowMs;
      const dueAt = last === undefined ? at : last + windowMs;
      if (
        before === null ||
        matters(before, reading.state, cycle) ||
        at >= dueAt
      ) {
        passedAt.set(key, at);
        held.delete(key);
        stop(key);
        return true;
      }
      const waiting = held.get(key);
      held.set(key, {
        ...reading,
        dueAt: Math.min(dueAt, waiting?.dueAt ?? dueAt),
      });
      if (!waiting || dueAt < waiting.dueAt) schedule(key, dueAt);
      return false;
    },

    // As the core stops: what is held is dropped, as a plug reports again
    // soon after the core starts.
    close() {
      for (const key of timers.keys()) stop(key);
      held.clear();
    },
  };
}
