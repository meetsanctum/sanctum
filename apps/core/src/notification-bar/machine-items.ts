import type { DeviceInfo, NotificationBarMachine } from "@meetsanctum/app-sdk";

import { readingOf } from "../devices/cycles.js";

// A washing machine, a dryer or a dishwasher on the notification bar, from
// the cycle the core tells by what its plug draws (devices/cycles.ts): while
// it runs, as something playing is carried, then Finished for 5 minutes, so
// someone who steps up to a screen soon after still sees it. Pressing the
// item opens the machine's page and clears it from every screen, since
// someone has seen it, and it goes as soon as the machine starts again.
// Only while its plug is on and answers, as its tile says Running and
// Finished only then.

/** How long a machine that has finished stays on the bar. */
export const finishedStaysMs = 5 * 60_000;

const idPrefix = "machine:";

type Machine = {
  room: string | null;
  state: NotificationBarMachine["state"];
  since: string;
};

export function createMachineItems() {
  const machines = new Map<string, Machine>();
  // When each machine finished, where someone opened that Finished from
  // the bar.
  const seen = new Map<string, string>();

  return {
    /** Follows a device as it is now. Returns whether its item may differ. */
    see(device: DeviceInfo) {
      if (
        device.cycle?.state !== "finished" ||
        seen.get(device.id) !== device.cycle.since
      ) {
        seen.delete(device.id);
      }
      const next = machineOf(device);
      const was = machines.get(device.id);
      if (!next) {
        return machines.delete(device.id);
      }
      machines.set(device.id, next);
      return (
        was?.room !== next.room ||
        was.state !== next.state ||
        was.since !== next.since
      );
    },

    /** Whether the bar follows this device. */
    follows: (id: string) => machines.has(id) || seen.has(id),

    forget(id: string) {
      seen.delete(id);
      return machines.delete(id);
    },

    /**
     * The machines' items, each with the time that orders it among what
     * plays (when it started, or when it finished), and when the first
     * Finished goes.
     */
    items(at: number) {
      let expires: number | undefined;
      const items: { item: NotificationBarMachine; since: number }[] = [];
      for (const [device, machine] of machines) {
        const since = Date.parse(machine.since);
        if (Number.isNaN(since)) continue;
        if (machine.state === "finished") {
          if (seen.get(device) === machine.since) continue;
          const ends = since + finishedStaysMs;
          if (ends <= at) continue;
          expires = Math.min(expires ?? ends, ends);
        }
        items.push({
          since,
          item: {
            kind: "machine",
            id: `${idPrefix}${device}`,
            device,
            room: machine.room,
            state: machine.state,
            since: machine.since,
          },
        });
      }
      return { items, expires };
    },

    /**
     * Someone opened a machine's page from its Finished. Returns whether
     * the ID was a machine's.
     */
    seen(id: string) {
      if (!id.startsWith(idPrefix)) return false;
      const device = id.slice(idPrefix.length);
      const machine = machines.get(device);
      if (machine?.state === "finished") seen.set(device, machine.since);
      return true;
    },
  };
}

function machineOf(device: DeviceInfo): Machine | undefined {
  const { cycle } = device;
  if (!cycle || device.availability === "offline") return;
  if (readingOf(device)?.on !== true) return;
  return { room: device.roomId, state: cycle.state, since: cycle.since };
}
