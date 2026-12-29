import { AsyncLocalStorage } from "node:async_hooks";
import { expect, it, vi } from "vitest";

import { defineApp, type CoreEvent } from "../src/index.js";
import type { CallBody, Outcome } from "../src/protocol.js";
import { createCallHost } from "../src/runner-calls.js";

// The core's events that waited for an app, handed over in one call: the
// runner hands each to the app's handlers in turn, as a call of its own
// would, and says how many it handled and which failed. One that runs out of
// its time ends the call there, for the core to hand the rest again.

const placeAdded = (name: string) =>
  ({
    name: "place.added",
    place: { kind: "room", id: name.toLowerCase(), name },
  }) as unknown as CoreEvent;

function runnerHearing(handle: (name: string) => Promise<void>) {
  const heard: string[] = [];
  const app = defineApp({
    id: "sanctum.example",
    name: "Example",
    version: "1.0.0",
    core: "^2.0.0",
    permissions: [{ id: "places.read", reason: "For the test." }],
    actions: [],
    events: [],
    async start(ctx) {
      await ctx.events.on("place.added", async (event) => {
        heard.push(event.place.name);
        await handle(event.place.name);
      });
    },
  });
  const storage = {
    call: vi.fn(() => ({ ended: false, end: vi.fn(), query: vi.fn() })),
    close: vi.fn(),
    sync: vi.fn(),
  };
  const runner = createCallHost({
    app,
    storage,
    request: vi.fn().mockResolvedValue(undefined),
    log: vi.fn(),
    answer: vi.fn(),
    delivering: new AsyncLocalStorage(),
  });
  const call = (id: string, body: CallBody, deadlineMs = 1_000) =>
    new Promise<Outcome>((resolve) => {
      runner.take(
        {
          type: "call",
          id,
          deadlineMs,
          actor: { kind: "app", id: "sanctum.example" },
          body,
        },
        resolve,
      );
    });
  return { heard, call, runner, storage };
}

it("hands each event to the app's handlers in turn, and says which failed", async () => {
  const { heard, call } = runnerHearing(async (name) => {
    if (name === "Hall") throw new Error("No hall here");
  });
  await call("1.1", { kind: "start", reason: "started" });

  const outcome = await call("1.2", {
    kind: "events",
    events: ["Office", "Hall", "Kitchen"].map(placeAdded),
    eachMs: 500,
  });

  expect(heard).toEqual(["Office", "Hall", "Kitchen"]);
  expect(outcome).toEqual({
    ok: true,
    value: { handled: 3, failures: [{ at: 1, message: "No hall here" }] },
  });
});

it("ends the call at an event whose handler runs out of its time", async () => {
  const { heard, call } = runnerHearing((name) =>
    name === "Hall" ? new Promise(() => undefined) : Promise.resolve(),
  );
  await call("1.1", { kind: "start", reason: "started" });

  const outcome = await call(
    "1.2",
    {
      kind: "events",
      events: ["Office", "Hall", "Kitchen"].map(placeAdded),
      eachMs: 30,
    },
    1_000,
  );

  expect(heard).toEqual(["Office", "Hall"]);
  expect(outcome).toEqual({
    ok: true,
    value: { handled: 2, failures: [{ at: 1, message: "timed out" }] },
  });
});

it("hands no more than the call's own time allows", async () => {
  vi.useFakeTimers();
  try {
    const { heard, call } = runnerHearing(
      () => new Promise((done) => setTimeout(done, 40)),
    );
    await call("1.1", { kind: "start", reason: "started" });

    const outcome = call(
      "1.2",
      {
        kind: "events",
        events: ["Office", "Hall", "Kitchen"].map(placeAdded),
        eachMs: 500,
      },
      60,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(heard).toEqual(["Office"]);
    await vi.advanceTimersByTimeAsync(40);
    expect(heard).toEqual(["Office", "Hall"]);
    await vi.advanceTimersByTimeAsync(20);

    expect(heard).toEqual(["Office", "Hall"]);
    await expect(outcome).resolves.toMatchObject({
      ok: true,
      value: { handled: 2 },
    });
  } finally {
    vi.useRealTimers();
  }
});

it("finishes the current event and drops the rest when the core ends a batch", async () => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  const { heard, call, runner } = runnerHearing(() => held);
  await call("1.1", { kind: "start", reason: "started" });

  let answered = false;
  const outcome = call("1.2", {
    kind: "events",
    events: ["Office", "Hall", "Kitchen"].map(placeAdded),
    eachMs: 500,
  }).then((answer) => {
    answered = true;
    return answer;
  });
  await expect.poll(() => heard).toEqual(["Office"]);
  runner.end("1.2");
  expect(answered).toBe(false);
  release();

  await expect(outcome).resolves.toEqual({
    ok: true,
    value: { handled: 1, failures: [] },
  });
  expect(heard).toEqual(["Office"]);
});

it("skips a batch the core ends before its first handler starts", async () => {
  const { heard, call, runner } = runnerHearing(async () => {});
  await call("1.1", { kind: "start", reason: "started" });

  const outcome = call("1.2", {
    kind: "events",
    events: ["Office", "Hall"].map(placeAdded),
    eachMs: 500,
  });
  runner.end("1.2");

  await expect(outcome).resolves.toEqual({
    ok: true,
    value: { handled: 0, failures: [] },
  });
  expect(heard).toEqual([]);
});

it("releases timed-out handler scopes before the connection is lost", async () => {
  vi.useFakeTimers();
  try {
    const { call, runner, storage } = runnerHearing(
      () => new Promise(() => {}),
    );
    await call("1.1", { kind: "start", reason: "started" });

    for (let at = 0; at < 3; at += 1) {
      const outcome = call(`1.${at + 2}`, {
        kind: "events",
        events: ["Office", "Hall"].map(placeAdded),
        eachMs: 30,
      });
      await vi.advanceTimersByTimeAsync(30);
      await expect(outcome).resolves.toMatchObject({
        ok: true,
        value: { handled: 1, failures: [{ at: 0, message: "timed out" }] },
      });
    }

    const scopes = storage.call.mock.results.slice(1).map(({ value }) => value);
    expect(scopes).toHaveLength(3);
    for (const scope of scopes) expect(scope.end).toHaveBeenCalledOnce();
    await runner.lost(100);
    for (const scope of scopes) expect(scope.end).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
