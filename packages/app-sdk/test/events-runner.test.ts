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
  const runner = createCallHost({
    app,
    storage: {
      call: vi.fn(() => ({ ended: false, end: vi.fn(), query: vi.fn() })),
      close: vi.fn(),
      sync: vi.fn(),
    },
    request: vi.fn().mockResolvedValue(undefined),
    log: vi.fn(),
    answer: vi.fn(),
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
  return { heard, call };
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
  const { heard, call } = runnerHearing(
    () => new Promise((done) => setTimeout(done, 40)),
  );
  await call("1.1", { kind: "start", reason: "started" });

  const outcome = await call(
    "1.2",
    {
      kind: "events",
      events: ["Office", "Hall", "Kitchen"].map(placeAdded),
      eachMs: 500,
    },
    60,
  );

  expect(heard).toEqual(["Office", "Hall"]);
  expect(outcome).toMatchObject({ ok: true, value: { handled: 2 } });
});
