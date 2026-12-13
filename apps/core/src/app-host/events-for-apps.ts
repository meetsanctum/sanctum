import { isDeepStrictEqual } from "node:util";

import {
  peopleReadPermission,
  outsideReadPermission,
  placesLocationPermission,
  placesReadPermission,
  type AppSettings,
  type CoreEvent,
  type CoreEventHandlers,
  type CoreEventName,
  type DeviceInfo,
  type EntityInfo,
  type PersonInfo,
  type Place,
  type Places,
} from "@meetsanctum/app-sdk";

import {
  eventsAnswerSchema,
  maxEventBytesPerCall,
  maxEventsPerCall,
  type EventsAnswer,
} from "@meetsanctum/app-sdk/protocol";

import type { CoreNounsFollower } from "../event-bus.js";
import { viewOf } from "../devices/views.js";
import { personForApps } from "../people/people.js";
import { deviceKinds, deviceViewOf, entityTypes } from "./app-access.js";
import { TimedOut, withTimeout } from "./errors.js";

// The core's events for apps: what happens to devices, places, people and
// the entities of standard types, and remotes' presses, handed to each
// running app that follows it, as its reads would show it: a device with the
// capabilities it may read, entities of the types it may read. They come
// from the core's event bus, which this follows (event-bus.ts). An app
// follows them from its start context and hears nothing once it stops; each
// app gets its events in order, one at a time, after the change has
// committed, and a handler that fails or takes too long is logged and holds
// up nothing else. An app's runner that takes them together is handed every
// event that waited while it handled the last, up to a call's worth, in one
// call, which saves a round trip across its socket for each. Apps never hear
// each other's own events: this follower has no place for them.

// What one change did, before and after; null where there was nothing.
type EventChange =
  | {
      noun: "device";
      // Its driver's own id for it, which only that driver hears of.
      key?: string;
      before: DeviceInfo | null;
      after: DeviceInfo | null;
    }
  | { noun: "place"; before: Place | null; after: Place | null }
  | { noun: "person"; before: PersonInfo | null; after: PersonInfo | null }
  | { noun: "entity"; before: EntityInfo | null; after: EntityInfo | null };

// A device as one app sees it, with the key it registered it by for its
// driver.
function deviceShownTo(
  device: DeviceInfo | null,
  appId: string,
  permissions: readonly string[],
  key: string | undefined,
) {
  if (!device) return null;
  const view = deviceViewOf(appId, permissions);
  const unkeyed = { ...device };
  delete unkeyed.key;
  const shown = viewOf(unkeyed, view);
  return shown && key && shown.driver === view.own ? { ...shown, key } : shown;
}

// A change as one app may read it: what it shows before and after, each
// null where it shows nothing.
function shownTo(
  change: EventChange,
  appId: string,
  permissions: readonly string[],
): EventChange {
  switch (change.noun) {
    case "device": {
      return {
        noun: "device",
        before: deviceShownTo(change.before, appId, permissions, change.key),
        after: deviceShownTo(change.after, appId, permissions, change.key),
      };
    }
    case "entity": {
      const types = entityTypes(permissions);
      const seen = (entity: EntityInfo | null) =>
        entity && types.includes(entity.type) ? entity : null;
      return {
        noun: "entity",
        before: seen(change.before),
        after: seen(change.after),
      };
    }
    case "place":
      return permissions.includes(placesReadPermission)
        ? change
        : { noun: "place", before: null, after: null };
    case "person":
      return permissions.includes(peopleReadPermission)
        ? change
        : { noun: "person", before: null, after: null };
  }
}

// The events a change makes, as one app may read it.
function eventsOf(change: EventChange): CoreEvent[] {
  const { noun, before, after } = change;
  if (
    noun === "entity" &&
    before &&
    after &&
    (before as EntityInfo).type !== (after as EntityInfo).type
  ) {
    return [
      ...eventsOf({ noun, before, after: null }),
      ...eventsOf({ noun, before: null, after }),
    ];
  }
  if (!before && after) {
    return [{ name: `${noun}.added`, [noun]: after } as CoreEvent];
  }
  if (before && !after) {
    return [{ name: `${noun}.removed`, [noun]: before } as CoreEvent];
  }
  if (before && after && JSON.stringify(before) !== JSON.stringify(after)) {
    return [{ name: `${noun}.changed`, [noun]: after, before } as CoreEvent];
  }
  return [];
}

// A queued event may outlive its grants. Narrow its original snapshot
// again for each handler, without turning lost access into a removal or
// adding data that was not visible when the event happened.
function eventShownTo(
  event: CoreEvent,
  appId: string,
  permissions: readonly string[],
): CoreEvent | undefined {
  if ("device" in event) {
    const device = deviceShownTo(
      event.device,
      appId,
      permissions,
      event.device.key,
    );
    if (!device) return;
    if (
      event.name === "device.pressed" &&
      !device.capabilities.some((each) => each.id === event.capability)
    ) {
      return;
    }
    if (event.name === "device.changed") {
      const before = deviceShownTo(
        event.before,
        appId,
        permissions,
        event.before.key,
      );
      if (!before || JSON.stringify(before) === JSON.stringify(device)) return;
      return { ...event, before, device };
    }
    return { ...event, device };
  }
  if ("place" in event && !permissions.includes(placesReadPermission)) return;
  if (
    event.name === "location.changed" &&
    !permissions.includes(placesLocationPermission)
  ) {
    return;
  }
  if (
    event.name === "outside.changed" &&
    !permissions.includes(outsideReadPermission)
  ) {
    return;
  }
  if ("person" in event && !permissions.includes(peopleReadPermission)) return;
  if (
    "entity" in event &&
    !entityTypes(permissions).includes(event.entity.type)
  ) {
    return;
  }
  return event;
}

// Every place by kind and id, the home first.
function placesOf(places: Places) {
  return new Map<string, Place>([
    ["home", { kind: "home", ...places.home }],
    ...places.floors.map((floor): [string, Place] => [
      `floor:${floor.id}`,
      { kind: "floor", ...floor },
    ]),
    ...places.rooms.map((room): [string, Place] => [
      `room:${room.id}`,
      { kind: "room", ...room },
    ]),
    ...places.zones.map((zone): [string, Place] => [
      `zone:${zone.id}`,
      { kind: "zone", ...zone },
    ]),
  ]);
}

// What a change of Places did to each place.
function placeChanges(before: Places, after: Places): EventChange[] {
  const was = placesOf(before);
  const is = placesOf(after);
  return [...new Set([...was.keys(), ...is.keys()])].map((key) => ({
    noun: "place",
    before: was.get(key) ?? null,
    after: is.get(key) ?? null,
  }));
}

type Log = (message: string) => void;

// What waits for an app apart at most. Past it the core drops them, and the
// app starts again to catch up.
const maxWaitingEvents = 1_000;
const maxWaitingBytes = 4 * 1024 * 1024;

/** Hands an app's runner several events in one call (an `events` call). */
export type HandOver = {
  // Whether its runner takes them together now.
  takes: () => boolean;
  handOver: (
    events: CoreEvent[],
    eachMs: number,
    signal: AbortSignal,
  ) => Promise<EventsAnswer>;
};

type Waiting = { event: CoreEvent; bytes: number };

// One running app's following: the events it asked for, its handlers and
// the deliveries still on their way to it.
type AppFollower = {
  // What the app may do now, its grants, read as each change comes.
  permissions: () => readonly string[];
  followed: Set<CoreEventName>;
  handlers: CoreEventHandlers;
  together?: HandOver;
  // What waits to be handed to it, in order, once its start has caught up.
  queue: Waiting[];
  isOpen: boolean;
  isDelivering: boolean;
  delivering: Promise<void>;
  stopped: boolean;
  ending: AbortController;
  run: (work: () => void | Promise<void>, ms: number) => Promise<void>;
  // Every event from the moment it began starting, kept until its start has
  // said which it follows, and how much waits for it.
  early?: Waiting[];
  overflowed: () => void;
  waiting: number;
  waitingBytes: number;
};

export function createEventsForApps(options: { timeoutMs: number; log: Log }) {
  const followers = new Map<string, AppFollower>();

  const failed = (error: unknown) =>
    error instanceof TimedOut
      ? "timed out"
      : error instanceof Error
        ? error.message
        : String(error);

  // What goes in one call: those that waited, in order, up to a call's worth,
  // and none past a change of what the app may do, so those after it are
  // narrowed by its new grants.
  function nextBatch(follower: AppFollower) {
    if (!follower.together?.takes()) return follower.queue.slice(0, 1);
    let bytes = 0;
    let count = 0;
    for (const { event, bytes: size } of follower.queue) {
      if (count === maxEventsPerCall) break;
      if (count > 0 && bytes + size > maxEventBytesPerCall) break;
      count += 1;
      bytes += size;
      if (event.name === "permissions.changed") break;
    }
    return follower.queue.slice(0, count);
  }

  // One event, to each of its handlers.
  async function handOne(
    appId: string,
    follower: AppFollower,
    event: CoreEvent,
  ) {
    for (const handler of follower.handlers.get(event.name) ?? []) {
      if (follower.stopped) {
        break;
      }
      try {
        // Each app gets its own copy, as across a boundary.
        await follower.run(() => {
          const shown = eventShownTo(event, appId, follower.permissions());
          if (shown) return handler(structuredClone(shown));
        }, options.timeoutMs);
      } catch (error) {
        options.log(
          `apps: ${appId} did not handle ${event.name} (${failed(error)})`,
        );
      }
    }
  }

  // Several, in one call, and how many of them it took: those after one
  // that ran out of time wait for the next call.
  async function handMany(
    appId: string,
    follower: AppFollower,
    batch: readonly Waiting[],
    together: HandOver,
  ) {
    let sent: { at: number; event: CoreEvent }[] = [];
    let answer: EventsAnswer | undefined;
    try {
      await follower.run(async () => {
        // Each is narrowed, as it goes, by what the app may do now.
        const permissions = follower.permissions();
        sent = batch.flatMap(({ event }, at) => {
          const shown = eventShownTo(event, appId, permissions);
          return shown ? [{ at, event: structuredClone(shown) }] : [];
        });
        if (sent.length === 0) return;
        answer = eventsAnswerSchema.parse(
          await together.handOver(
            sent.map(({ event }) => event),
            options.timeoutMs,
            follower.ending.signal,
          ),
        );
      }, options.timeoutMs * batch.length);
    } catch (error) {
      for (const { event } of sent) {
        options.log(
          `apps: ${appId} did not handle ${event.name} (${failed(error)})`,
        );
      }
      return batch.length;
    }
    if (!answer) return batch.length;
    for (const { at, message } of answer.failures) {
      const event = sent[at]?.event;
      if (event) {
        options.log(`apps: ${appId} did not handle ${event.name} (${message})`);
      }
    }
    if (answer.handled === 0) {
      options.log(
        `apps: ${appId} did not handle ${sent[0]!.event.name} (it handled none of its call)`,
      );
    }
    // It always takes at least one, so the queue moves on.
    const handled = Math.max(1, answer.handled);
    return handled >= sent.length ? batch.length : sent[handled]!.at;
  }

  // Hands it what waits, until nothing does.
  async function deliverQueued(appId: string, follower: AppFollower) {
    try {
      while (!follower.stopped && follower.queue.length > 0) {
        const batch = nextBatch(follower);
        const together = follower.together;
        const handled =
          batch.length > 1 && together
            ? await handMany(appId, follower, batch, together)
            : (await handOne(appId, follower, batch[0]!.event), 1);
        for (const { bytes } of follower.queue.splice(0, handled)) {
          follower.waiting -= 1;
          follower.waitingBytes -= bytes;
        }
      }
    } finally {
      // Before anything else can queue an event, which starts this again.
      follower.isDelivering = false;
    }
  }

  // Starts handing it what waits, unless that's under way or its start
  // hasn't caught up.
  function kick(appId: string, follower: AppFollower) {
    if (!follower.isOpen || follower.isDelivering) return;
    follower.isDelivering = true;
    // Once what queued it has finished, as the change it tells of has.
    follower.delivering = Promise.resolve().then(() =>
      deliverQueued(appId, follower),
    );
  }

  function deliver(appId: string, follower: AppFollower, event: CoreEvent) {
    if (follower.stopped) {
      return;
    }
    const bytes = Buffer.byteLength(JSON.stringify(event));
    if (
      follower.waiting >= maxWaitingEvents ||
      follower.waitingBytes + bytes > maxWaitingBytes
    ) {
      options.log(`apps: ${appId} fell behind the core's events`);
      follower.stopped = true;
      follower.early = undefined;
      follower.overflowed();
      return;
    }
    follower.waiting += 1;
    follower.waitingBytes += bytes;
    if (follower.early) {
      follower.early.push({ event, bytes });
      return;
    }
    follower.queue.push({ event, bytes });
    kick(appId, follower);
  }

  // Whether it wants an event of this name, or can't say yet.
  const wants = (follower: AppFollower, name: CoreEventName) =>
    Boolean(follower.early) || follower.followed.has(name);

  function changed(change: EventChange) {
    for (const [appId, follower] of followers) {
      if (follower.followed.size === 0 && !follower.early) {
        continue;
      }
      for (const event of eventsOf(
        shownTo(change, appId, follower.permissions()),
      )) {
        if (wants(follower, event.name)) {
          deliver(appId, follower, event);
        }
      }
    }
  }

  // What the core's modules publish (event-bus.ts), as the bus's follower.
  // It has no handler for apps' own events, which apps never hear.
  const follower = {
    "device.changed"({ key, before, after }) {
      changed({ noun: "device", ...(key ? { key } : {}), before, after });
    },

    // A press, for the apps that may read its button, unless a capture
    // holds it.
    "device.pressed"({ device, capability, action, isCaptured }) {
      if (isCaptured) return;
      for (const [appId, follower] of followers) {
        if (!wants(follower, "device.pressed")) {
          continue;
        }
        const shown = viewOf(device, {
          kinds: deviceKinds(follower.permissions()).reads,
        });
        if (shown?.capabilities.some((each) => each.id === capability)) {
          deliver(appId, follower, {
            name: "device.pressed",
            device: shown,
            capability,
            action,
          });
        }
      }
    },

    "places.changed"({ before, after }) {
      for (const change of placeChanges(before, after)) {
        changed(change);
      }
    },

    // Where the home is, for the apps that may read that.
    "location.changed"({ before, after }) {
      for (const [appId, follower] of followers) {
        if (
          wants(follower, "location.changed") &&
          follower.permissions().includes(placesLocationPermission)
        ) {
          deliver(appId, follower, {
            name: "location.changed",
            location: after,
            before,
          });
        }
      }
    },

    // The outside temperature, for the apps that may read it.
    "outside.changed"({ before, after }) {
      for (const [appId, follower] of followers) {
        if (
          wants(follower, "outside.changed") &&
          follower.permissions().includes(outsideReadPermission)
        ) {
          deliver(appId, follower, {
            name: "outside.changed",
            temperature: after,
            before,
          });
        }
      }
    },

    "person.changed"({ before, after }) {
      const was = before && personForApps(before);
      const is = after && personForApps(after);
      // A change apps don't see, as to a person's language, is none to them.
      if (was && is && isDeepStrictEqual(was, is)) return;
      changed({ noun: "person", before: was, after: is });
    },

    "entity.changed"({ before, after }) {
      changed({ noun: "entity", before, after });
    },
  } satisfies Required<CoreNounsFollower>;

  return {
    // The bus's follower: what happened to the core's nouns.
    follower,

    // A running app, from its start: where its start context keeps its
    // handlers and how it asks for an event, which calls.ts has checked.
    // What happens meanwhile waits for `started`, once the start hook has
    // caught up, so the two never interleave.
    //
    // It hears what happened from the moment this is called, which is when its
    // reads' snapshot was taken, once it has said what it follows, and
    // `overflowed` says when too much waits for it.
    start(
      appId: string,
      permissions: () => readonly string[],
      overflowed: () => void,
      run: AppFollower["run"] = (work, ms) =>
        withTimeout(Promise.resolve().then(work), ms),
    ) {
      const follower: AppFollower = {
        permissions,
        followed: new Set(),
        handlers: new Map(),
        queue: [],
        isOpen: false,
        isDelivering: false,
        delivering: Promise.resolve(),
        stopped: false,
        ending: new AbortController(),
        run,
        waiting: 0,
        waitingBytes: 0,
        early: [],
        overflowed,
      };
      followers.set(appId, follower);
      return {
        handlers: follower.handlers,
        follow: (name: CoreEventName) => void follower.followed.add(name),
        // Its runner takes several events in one call.
        together(handOver: HandOver) {
          follower.together = handOver;
        },
        started() {
          const early = follower.early ?? [];
          follower.early = undefined;
          for (const waiting of early) {
            if (follower.followed.has(waiting.event.name)) {
              follower.queue.push(waiting);
            } else {
              follower.waiting -= 1;
              follower.waitingBytes -= waiting.bytes;
            }
          }
          follower.isOpen = true;
          kick(appId, follower);
        },
      };
    },

    // The app stops: what has not reached it yet never will, and the
    // handler it is in finishes or times out first.
    async stop(appId: string) {
      const follower = followers.get(appId);
      if (!follower) {
        return;
      }
      followers.delete(appId);
      follower.stopped = true;
      follower.ending.abort();
      await follower.delivering;
    },

    // The household changed what one app may do: only that app hears it.
    permissions(
      appId: string,
      before: readonly string[],
      granted: readonly string[],
    ) {
      const follower = followers.get(appId);
      if (follower && wants(follower, "permissions.changed")) {
        deliver(appId, follower, {
          name: "permissions.changed",
          granted: [...granted],
          before: [...before],
        });
      }
    },

    // Someone changed one app's own settings: only that app hears it.
    settings(appId: string, before: AppSettings, settings: AppSettings) {
      const follower = followers.get(appId);
      if (follower && wants(follower, "settings.changed")) {
        deliver(appId, follower, {
          name: "settings.changed",
          settings: { ...settings },
          before: { ...before },
        });
      }
    },
  };
}

export type EventsForApps = ReturnType<typeof createEventsForApps>;
