import { defineApp, type CoreEvent, type Places } from "@meetsanctum/app-sdk";
import type { EventsAnswer } from "@meetsanctum/app-sdk/protocol";
import { describe, expect, it, vi } from "vitest";

import { createEventsForApps } from "../src/app-host/events-for-apps.js";
import { createEventBus } from "../src/event-bus.js";
import { claimed, post, testCore } from "./support.js";

// An app whose runner takes several events in one call: the events that
// waited while it handled the last go together, in order, up to 32 or
// 256 KB a call and no further than a change of what it may do; those after
// one that ran out of its time are handed again, once. A runner that doesn't
// take them together gets them one at a time.

const nowhere: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [],
  zones: [],
};

const rooms = (names: readonly string[]): Places => ({
  ...nowhere,
  rooms: names.map((name) => ({ id: name, name })) as Places["rooms"],
});

const names = (events: readonly CoreEvent[]) =>
  events.map((event) =>
    event.name === "place.added" ? event.place.name : event.name,
  );

const settled = () => new Promise((done) => setTimeout(done, 5));

function setUp({ takes = true } = {}) {
  const log = vi.fn();
  const events = createEventsForApps({ timeoutMs: 1_000, log });
  const bus = createEventBus({ log: () => undefined });
  bus.setFollowers([["events for apps", events.follower]]);
  let permissions = ["places.read"];
  const following = events.start("sanctum.example", () => permissions, vi.fn());
  // One at a time, the first held until the test lets it go.
  const one: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  following.handlers.set("place.added", [
    (async (event: CoreEvent) => {
      one.push(...names([event]));
      if (one.length === 1) await held;
    }) as never,
  ]);
  following.handlers.set("permissions.changed", [
    (async (event: CoreEvent) => void one.push(event.name)) as never,
  ]);
  // Together, each call as it came, and what it answers.
  const calls: CoreEvent[][] = [];
  const answers: ((
    events: CoreEvent[],
    signal: AbortSignal,
  ) => EventsAnswer | undefined | Promise<EventsAnswer>)[] = [];
  following.together({
    takes: () => takes,
    handOver: async (handed, _eachMs, signal) => {
      calls.push(handed);
      return (
        (await answers.shift()?.(handed, signal)) ?? {
          handled: handed.length,
          failures: [],
        }
      );
    },
  });
  following.follow("place.added");
  following.follow("permissions.changed");
  following.started();
  let added: string[] = [];
  const add = (...more: string[]) => {
    const before = rooms(added);
    added = [...added, ...more];
    bus.publish({ name: "places.changed", before, after: rooms(added) });
  };
  return {
    events,
    add,
    one,
    release,
    calls,
    answers,
    log,
    revoke: () => {
      const before = permissions;
      permissions = [];
      events.permissions("sanctum.example", before, permissions);
    },
  };
}

describe("an app's runner that takes its events together", () => {
  it("gets those that waited while it handled one in one call, in order", async () => {
    const { add, one, release, calls } = setUp();
    add("Office");
    await settled();
    add("Hall");
    add("Kitchen", "Study");
    await settled();
    expect(calls).toEqual([]);

    release();
    await settled();

    expect(one).toEqual(["Office"]);
    expect(calls.map(names)).toEqual([["Hall", "Kitchen", "Study"]]);
  });

  it("gets no more than 32 events in one call", async () => {
    const { add, release, calls } = setUp();
    add("First");
    await settled();
    const many = Array.from({ length: 40 }, (_, at) => `Room ${at}`);
    add(...many);

    release();
    await settled();

    expect(calls.map((call) => call.length)).toEqual([32, 8]);
    expect(calls.flatMap(names)).toEqual(many);
  });

  it("gets no more than 256 KB in one call, and one alone as a call of its own", async () => {
    const { add, one, release, calls } = setUp();
    add("First");
    await settled();
    // A room's name is its id here too, so each is twice its name.
    const long = (at: number) => `${at} ${"x".repeat(60 * 1024)}`;
    add(long(1), long(2), long(3));
    add(`4 ${"x".repeat(150 * 1024)}`);

    release();
    await settled();

    expect(calls.map((call) => call.length)).toEqual([2]);
    expect(one.map((name) => name.split(" ")[0])).toEqual(["First", "3", "4"]);
  });

  it("hears a change of what it may do at the end of a call, and what comes after in the next", async () => {
    const { events, add, one, release, calls } = setUp();
    add("Office");
    await settled();
    add("Hall");
    events.permissions("sanctum.example", ["places.read"], ["places.read"]);
    add("Kitchen");

    release();
    await settled();

    expect(calls.map(names)).toEqual([["Hall", "permissions.changed"]]);
    expect(one).toEqual(["Office", "Kitchen"]);
  });

  it("gets nothing it may no longer read by the time the call goes", async () => {
    const { add, one, release, revoke, calls } = setUp();
    add("Office");
    await settled();
    add("Hall", "Kitchen");
    revoke();

    release();
    await settled();

    // Narrowed as each goes, by what it may do then.
    expect(calls.map(names)).toEqual([["permissions.changed"]]);
    expect(one).toEqual(["Office"]);
  });

  it("is handed again what came after one that ran out of its time, once", async () => {
    const { add, release, calls, answers, log } = setUp();
    answers.push(() => ({
      handled: 2,
      failures: [{ at: 1, message: "timed out" }],
    }));
    add("Office");
    await settled();
    add("Hall", "Kitchen", "Study", "Attic");

    release();
    await settled();

    expect(calls.map(names)).toEqual([
      ["Hall", "Kitchen", "Study", "Attic"],
      ["Study", "Attic"],
    ]);
    expect(log).toHaveBeenCalledWith(
      "apps: sanctum.example did not handle place.added (timed out)",
    );
  });

  it("logs the first event a call handled none of, and hands the rest again", async () => {
    const { add, one, release, calls, answers, log } = setUp();
    answers.push(() => ({ handled: 0, failures: [] }));
    add("Office");
    await settled();
    add("Hall", "Kitchen", "Study");

    release();
    await expect
      .poll(() => calls.map(names))
      .toEqual([
        ["Hall", "Kitchen", "Study"],
        ["Kitchen", "Study"],
      ]);

    expect(one).toEqual(["Office"]);
    expect(log.mock.calls.flat()).toEqual([
      "apps: sanctum.example did not handle place.added (it handled none of its call)",
    ]);
  });

  it("goes on past a call that failed, and says so for each of its events", async () => {
    const { add, one, release, calls, answers, log } = setUp();
    answers.push(() => {
      throw new Error("The connection to the core has gone");
    });
    add("Office");
    await settled();
    add("Hall", "Kitchen");

    release();
    await settled();
    add("Study");
    await settled();

    await expect.poll(() => one).toEqual(["Office", "Study"]);
    expect(calls.map(names)).toEqual([["Hall", "Kitchen"]]);
    expect(log.mock.calls.flat()).toEqual([
      "apps: sanctum.example did not handle place.added (The connection to the core has gone)",
      "apps: sanctum.example did not handle place.added (The connection to the core has gone)",
    ]);
  });

  it("ends the active batch when stopping, and waits for its current event", async () => {
    const { events, add, release, calls, answers } = setUp();
    let signal: AbortSignal | undefined;
    let finish!: (answer: EventsAnswer) => void;
    answers.push((_events, ending) => {
      signal = ending;
      return new Promise((done) => (finish = done));
    });
    add("Office");
    await settled();
    add("Hall", "Kitchen", "Study");

    release();
    await expect.poll(() => signal).toBeDefined();
    let stopped = false;
    const stopping = events
      .stop("sanctum.example")
      .then(() => (stopped = true));
    expect(signal!.aborted).toBe(true);
    await settled();
    expect(stopped).toBe(false);

    finish({ handled: 1, failures: [] });
    await stopping;
    add("Attic");
    await settled();

    expect(calls.map(names)).toEqual([["Hall", "Kitchen", "Study"]]);
  });
});

describe("an app's runner that takes them one at a time", () => {
  it("gets each in a call of its own, in order", async () => {
    const { add, one, release, calls } = setUp({ takes: false });
    add("Office");
    await settled();
    add("Hall", "Kitchen");

    release();
    await settled();

    expect(calls).toEqual([]);
    expect(one).toEqual(["Office", "Hall", "Kitchen"]);
  });
});

describe("an app apart, through its runner", () => {
  it("hears every room added while it was busy, in order and once, past one whose handler ran out of its time", async () => {
    const heard: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const app = defineApp({
      id: "sanctum.example",
      name: "Rooms",
      version: "0.1.0",
      core: "^2.0.0",
      permissions: [{ id: "places.read", reason: "For the test." }],
      actions: [],
      events: [],
      async start(ctx) {
        await ctx.events.on("place.added", async (event) => {
          heard.push(event.place.name);
          if (event.place.name === "Office") await held;
          if (event.place.name === "Kitchen") await new Promise(() => {});
        });
      },
    });
    const core = await testCore({
      apps: [{ app, origin: "system" }],
      appTimeoutMs: 400,
    });
    const maya = await claimed(core);
    const add = (name: string) =>
      post(core, "/api/places/rooms/add", { name }, maya);

    await add("Office");
    await expect.poll(() => heard).toEqual(["Office"]);
    for (const name of ["Hall", "Kitchen", "Study", "Attic"]) await add(name);
    release();

    await expect
      .poll(() => heard, { timeout: 3_000 })
      .toEqual(["Office", "Hall", "Kitchen", "Study", "Attic"]);
    expect(core.logs).toContain(
      "apps: sanctum.example did not handle place.added (timed out)",
    );
    await new Promise((done) => setTimeout(done, 100));
    expect(heard).toHaveLength(5);
  });
});
