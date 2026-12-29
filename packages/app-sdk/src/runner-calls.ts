import { z } from "zod";

import {
  createAppContext,
  createRequestContext,
  type AppContext,
  type CoreCalls,
} from "./context.js";
import type {
  CoreEvent,
  CoreEventHandler,
  CoreEventHandlers,
} from "./core-events.js";
import type { DriverCancelAdd, DriverCancelRepair } from "./device-asking.js";
import type { DriverRepair } from "./device-problems.js";
import type { DriverStaysOn } from "./device-shown-as.js";
import type { DriverDiscovery } from "./discovery.js";
import type { DriverAdd } from "./found-devices.js";
import type { DriverCommand, DriverMove } from "./devices.js";
import type { DriverDevice } from "./firmware.js";
import type { AssistantRequest } from "./requests.js";
import {
  isActionError,
  isNotReady,
  type ActionDefinition,
  type Actor,
  type AppDefinition,
  type StartInfo,
  type StopInfo,
} from "./index.js";
import type { DriverRemoval } from "./pairing.js";
import {
  coreCallMethods,
  failureOf,
  type CallMessage,
  type CoreCallMethod,
  type DriverHook,
  type EventsAnswer,
  type Outcome,
} from "./protocol.js";
import type { AppStorage } from "./storage-calls.js";

// What a runner does with the calls the core makes: it runs the app's code,
// one context per call. Each
// context's database calls stay here, and everything else crosses the socket
// naming the call it belongs to. A call's transaction ends with it: its time
// running out, or its end, rolls back what it left open.

type StorageCall = ReturnType<AppStorage["call"]>;
type CallLifetime = Pick<StorageCall, "ended" | "end"> &
  Partial<Pick<StorageCall, "query">>;
type Scope = { id: string; call: CallLifetime };

/**
 * A value that follows the code `run` calls, across its waits and whatever it
 * sets off, as Node's AsyncLocalStorage keeps one.
 */
export type CallStore<T> = {
  run<R>(value: T, work: () => R): R;
  getStore(): T | undefined;
};

// The context from `start` until `stop`, which the app's handlers close over.
type Running = {
  ctx: AppContext;
  lifetime: Scope;
  handlers: CoreEventHandlers;
};

type Hook = (ctx: AppContext, params: unknown) => Promise<unknown>;
type Driver = NonNullable<AppDefinition["driver"]>;

// Each hook of the Drivers contract, when the driver has it. They are methods
// on the app's own objects, so each is called on them.
const driverHooks: Record<DriverHook, (driver: Driver) => Hook | undefined> = {
  command: (driver) => (ctx, params) =>
    driver.command(ctx, params as DriverCommand),
  move: (driver) =>
    driver.move && ((ctx, params) => driver.move!(ctx, params as DriverMove)),
  "pairing.open": ({ pairing }) =>
    pairing &&
    ((ctx, params) => pairing.open(ctx, params as { seconds: number })),
  "pairing.close": ({ pairing }) => pairing && ((ctx) => pairing.close(ctx)),
  remove: (driver) =>
    driver.remove &&
    ((ctx, params) => driver.remove!(ctx, params as DriverRemoval)),
  "firmware.check": ({ firmware }) =>
    firmware && ((ctx, params) => firmware.check(ctx, params as DriverDevice)),
  "firmware.update": ({ firmware }) =>
    firmware && ((ctx, params) => firmware.update(ctx, params as DriverDevice)),
  "firmware.stop": ({ firmware }) =>
    firmware && ((ctx, params) => firmware.stop(ctx, params as DriverDevice)),
  probe: (driver) =>
    driver.probe &&
    ((ctx, params) => driver.probe!(ctx, params as DriverDevice)),
  identify: (driver) =>
    driver.identify &&
    ((ctx, params) => driver.identify!(ctx, params as DriverDevice)),
  staysOn: (driver) =>
    driver.staysOn &&
    ((ctx, params) => driver.staysOn!(ctx, params as DriverStaysOn)),
  repair: (driver) =>
    driver.repair &&
    ((ctx, params) => driver.repair!(ctx, params as DriverRepair)),
  discovered: (driver) =>
    driver.discovered &&
    ((ctx, params) => driver.discovered!(ctx, params as DriverDiscovery)),
  add: (driver) =>
    driver.add && ((ctx, params) => driver.add!(ctx, params as DriverAdd)),
  cancelAdd: (driver) =>
    driver.cancelAdd &&
    ((ctx, params) => driver.cancelAdd!(ctx, params as DriverCancelAdd)),
  cancelRepair: (driver) =>
    driver.cancelRepair &&
    ((ctx, params) => driver.cancelRepair!(ctx, params as DriverCancelRepair)),
};

// How work ended. A refusal keeps its code; anything else is the app's failure.
async function outcomeOf(work: () => unknown): Promise<Outcome> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (isNotReady(error)) {
      return failureOf(error, "not_ready");
    }
    return isActionError(error)
      ? failureOf(error, error.code)
      : failureOf(error);
  }
}

// Whether work settles within its time. It goes on after that either way.
async function within(work: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = await Promise.race([
    work.then(() => true),
    new Promise<boolean>((done) => {
      timer = setTimeout(done, ms, false);
    }),
  ]);
  clearTimeout(timer);
  return settled;
}

// What the app's own schema makes of a value. A schema's transform or
// refinement is app code too, and may throw instead of answering.
function parsed(schema: z.ZodType, value: unknown) {
  try {
    return { result: schema.safeParse(value) };
  } catch (error) {
    return { threw: error };
  }
}

export function createCallHost(options: {
  app: AppDefinition;
  storage: AppStorage;
  /** Carries one of the app's calls to the core, naming the call it belongs to. */
  request: (
    call: string,
    method: CoreCallMethod,
    params: unknown[],
    hasEnded: () => boolean,
  ) => Promise<unknown>;
  answer: (call: string, outcome: Outcome) => void;
  log: (message: string) => void;
  /** Where the delivery under way is kept, its own for each app. */
  delivering: CallStore<Scope>;
}) {
  const { app, storage } = options;
  const appId = app.id;
  const actions = new Map<string, ActionDefinition>(
    app.actions.map((action) => [action.id, action]),
  );
  // The delivery of a core's event that is under way, followed across awaits
  // and the work it sets off, so a handler that runs late can't reach into the
  // start context's call or the next delivery's.
  const { delivering } = options;
  let running: Running | undefined;
  let stopping: Promise<Outcome> | undefined;
  // The calls under way, which end with the connection they came on.
  const open = new Set<Scope>();
  // A start hook under way, which a stop never overlaps.
  let starting: Promise<unknown> | undefined;
  // The requests and event batches under way by their call, whose signal
  // the core's `end` aborts.
  const callsUnderWay = new Map<string, AbortController>();
  let connection = 0;
  // It went on through a lost core, with a resume to catch up, and waits for
  // the next core's start; one that doesn't come stops it.
  let suspended = false;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;

  // Nothing reaches the app before `start` returns or its time runs out: calls
  // wait here, within their own time limit.
  let opened: () => void = () => undefined;
  let afterStart = new Promise<void>((open) => (opened = open));

  function callsOf(current: () => Scope, lifetime?: Scope): CoreCalls {
    const remote = Object.fromEntries(
      coreCallMethods.map((method) => [
        method,
        async (...params: unknown[]) => {
          const scope = current();
          if (!scope.id) {
            throw new Error("The connection to the core has gone");
          }
          const hasEnded = () =>
            scope.call.ended || lifetime?.call.ended === true;
          if (hasEnded()) {
            throw new Error(`This call to ${appId} has ended`);
          }
          return options.request(scope.id, method, params, hasEnded);
        },
      ]),
    );
    return {
      ...remote,
      async query(query: Parameters<CoreCalls["query"]>[0]) {
        const run = current().call.query;
        if (!run) throw new Error("App data goes through actions");
        return run(query);
      },
      log: options.log,
    } as CoreCalls;
  }

  // Runs work as a call of its own, whose storage ends with it or when its
  // time runs out. App code goes on after that, since JavaScript cannot stop
  // it, but it changes nothing more.
  async function inCall<T>(
    id: string,
    deadlineMs: number,
    work: (scope: Scope) => Promise<T>,
    lifetime: CallLifetime = storage.call(),
    onTimeout?: () => void,
  ) {
    const scope = { id, call: lifetime };
    open.add(scope);
    const timer = setTimeout(() => {
      lifetime.end();
      open.delete(scope);
      onTimeout?.();
    }, deadlineMs);
    try {
      return await work(scope);
    } finally {
      clearTimeout(timer);
      lifetime.end();
      open.delete(scope);
    }
  }

  const contextOf = (scope: Scope, actor: Actor) =>
    createAppContext({
      appId,
      actor,
      app,
      core: callsOf(() => scope),
    });

  async function start(
    id: string,
    actor: Actor,
    deadlineMs: number,
    info: StartInfo,
    on: number,
    update?: string,
  ) {
    const arrived = Date.now();
    // A stop under way finishes first, so the two hooks never overlap.
    if (stopping && !(await within(stopping, deadlineMs))) {
      return failureOf(`${appId} was still stopping`);
    }
    if (on !== connection)
      return failureOf("The connection to the core has gone");
    if (running && suspended) {
      suspended = false;
      clearTimeout(resumeTimer);
      // The core restarted: the app goes on.
      if (info.reason === "started" && !update) {
        return resume(id, deadlineMs - (Date.now() - arrived), info);
      }
      // Anything else is a start afresh, once what ran has stopped.
      const stopped = await stop(deadlineMs - (Date.now() - arrived), {
        reason: "restarting",
      });
      if (!stopped.ok) return stopped;
      if (on !== connection)
        return failureOf("The connection to the core has gone");
    }
    if (running) {
      return failureOf(`${appId} has already started`);
    }
    const open = opened;
    const lifetime = { id, call: storage.call() };
    const handlers: CoreEventHandlers = new Map();
    const ctx = createAppContext({
      appId,
      actor,
      app,
      handlers,
      core: callsOf(() => delivering.getStore() ?? lifetime, lifetime),
    });
    running = { ctx, lifetime, handlers };
    const timer = setTimeout(open, deadlineMs - (Date.now() - arrived));
    const work = outcomeOf(async () => {
      await app.start?.(ctx, info);
      // The core commits an update on this, so it has to be on the disk first.
      if (update) {
        await storage.sync();
        return { synced: update };
      }
    });
    starting = work;
    const outcome = await work;
    if (starting === work) starting = undefined;
    clearTimeout(timer);
    // One that isn't ready hasn't started: nothing reaches it, and the core
    // calls this again when it tries again.
    if (!outcome.ok && outcome.code === "not_ready") {
      running = undefined;
      lifetime.call.end();
      return outcome;
    }
    open();
    return outcome;
  }

  // The context its start was given goes on under this start's call: the events
  // it follows are followed again, from this start's snapshot, and its resume
  // catches up. One that fails stops, so a later start begins afresh.
  async function resume(id: string, deadlineMs: number, info: StartInfo) {
    const current = running!;
    const open = opened;
    current.lifetime.id = id;
    const timer = setTimeout(open, deadlineMs);
    const core = callsOf(() => current.lifetime, current.lifetime);
    const work = outcomeOf(async () => {
      for (const name of current.handlers.keys()) {
        await core.follow(name);
      }
      await app.resume!(current.ctx, info);
    });
    starting = work;
    const outcome = await work;
    if (starting === work) starting = undefined;
    clearTimeout(timer);
    if (!outcome.ok) {
      await stop(deadlineMs, { reason: "restarting" });
      return outcome;
    }
    open();
    return outcome;
  }

  function stop(deadlineMs: number, info: StopInfo) {
    const current = running;
    if (!current) {
      return stopping ?? Promise.resolve<Outcome>({ ok: true });
    }
    running = undefined;
    // It can start again, and nothing reaches it until it has.
    afterStart = new Promise<void>((open) => (opened = open));
    const { lifetime, ctx } = current;
    const timer = setTimeout(() => lifetime.call.end(), deadlineMs);
    stopping = outcomeOf(async () => {
      await app.stop?.(ctx, info);
    }).finally(() => {
      clearTimeout(timer);
      lifetime.call.end();
      stopping = undefined;
    });
    return stopping;
  }

  async function stopWithin(capMs: number) {
    const stopped = running
      ? stop(capMs, { reason: "restarting" })
      : (stopping ?? Promise.resolve<Outcome>({ ok: true }));
    let isStopped = false;
    const settled = await within(
      stopped.then((outcome) => {
        isStopped = outcome.ok;
      }),
      capMs,
    );
    return settled && isStopped;
  }

  async function action(
    { id, actor }: CallMessage,
    deadlineMs: number,
    actionId: string,
    rawInput: unknown,
  ): Promise<Outcome> {
    const declared = actions.get(actionId);
    if (!declared) {
      return failureOf(`${appId} has no action ${actionId}`, "not_found");
    }
    const input = parsed(declared.input, rawInput);
    if (!input.result) {
      return failureOf(
        `${declared.id}'s schema failed: ${String(input.threw)}`,
      );
    }
    if (!input.result.success) {
      return failureOf(z.prettifyError(input.result.error), "invalid_request");
    }
    const data = input.result.data;
    const outcome = await inCall(id, deadlineMs, (scope) =>
      outcomeOf(() => declared.run(contextOf(scope, actor), data as never)),
    );
    if (!outcome.ok) {
      return outcome;
    }
    const output = parsed(declared.output, outcome.value);
    if (!output.result?.success) {
      return failureOf(
        `${declared.id} returned something its output schema refuses`,
      );
    }
    return { ok: true, value: output.result.data };
  }

  // Someone's request, for Sanctum's Assistant: its handler answers with
  // request.reply, a call to the core like any other of the call's.
  async function request(
    { id, actor }: CallMessage,
    deadlineMs: number,
    asked: AssistantRequest,
    steering: AbortController,
  ): Promise<Outcome> {
    const handler = app.requests;
    if (!handler) {
      return failureOf(`${appId} answers no requests`, "unavailable");
    }
    let ended = false;
    const outcome = await inCall(
      id,
      deadlineMs,
      (scope) => {
        const core = callsOf(() => scope);
        const ctx = createRequestContext({ appId, actor, app, core });
        return outcomeOf(() =>
          handler.call(app, ctx, {
            ...asked,
            signal: steering.signal,
            reply: (reply) => core.replyRequest(reply),
            progress: (steps) => core.progressRequest(steps),
          }),
        );
      },
      {
        get ended() {
          return ended;
        },
        end() {
          ended = true;
        },
      },
      () => steering.abort(),
    );
    return outcome.ok ? { ok: true, value: null } : outcome;
  }

  function driverCall(
    { id, actor }: CallMessage,
    deadlineMs: number,
    hook: DriverHook,
    params: unknown,
  ): Promise<Outcome> {
    const run = app.driver && driverHooks[hook](app.driver);
    if (!run) {
      return Promise.resolve(
        failureOf(`${appId} has no driver hook ${hook}`, "unavailable"),
      );
    }
    return inCall(id, deadlineMs, (scope) =>
      outcomeOf(() => run(contextOf(scope, actor), params)),
    );
  }

  // Someone removes the app: its last tidying, in a call's own scope, as
  // a driver's hooks run. One without the hook has nothing to tidy.
  function uninstall(
    { id, actor }: CallMessage,
    deadlineMs: number,
  ): Promise<Outcome> {
    const run = app.uninstall;
    if (!run) return Promise.resolve<Outcome>({ ok: true });
    return inCall(id, deadlineMs, (scope) =>
      outcomeOf(() => run.call(app, contextOf(scope, actor))),
    );
  }

  // Each of the app's handlers in turn, the first failure answering for them
  // all: one that fails holds up nothing else.
  async function deliver(
    id: string,
    deadlineMs: number,
    event: CoreEvent,
    on: number,
  ) {
    const handlers = (running?.handlers.get(event.name) ??
      []) as CoreEventHandler[];
    const deadline = Date.now() + deadlineMs;
    let failure: Outcome | undefined;
    for (const handler of handlers) {
      if (on !== connection)
        return failureOf("The connection to the core has gone");
      const left = deadline - Date.now();
      if (left <= 0) {
        return failure ?? failureOf(`${event.name} ran out of time`);
      }
      const outcome = await inCall(id, left, (scope) =>
        outcomeOf(() => delivering.run(scope, () => handler(event))),
      );
      if (!outcome.ok) {
        failure ??= outcome;
      }
    }
    return failure ?? { ok: true as const };
  }

  // The events that waited for the app, each in turn, as an `event` call of
  // its own would be: one whose handlers run past `eachMs` ends the call
  // there, and the core hands the rest again, while it goes on.
  async function deliverEach(
    id: string,
    deadlineMs: number,
    events: readonly CoreEvent[],
    eachMs: number,
    on: number,
    signal: AbortSignal,
  ): Promise<Outcome> {
    const deadline = Date.now() + deadlineMs;
    const answer: EventsAnswer = { handled: 0, failures: [] };
    for (const event of events) {
      if (signal.aborted) break;
      if (on !== connection)
        return failureOf("The connection to the core has gone");
      const left = Math.min(eachMs, deadline - Date.now());
      if (left <= 0) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const outcome = await Promise.race([
        deliver(id, left, event, on),
        new Promise<undefined>((done) => {
          timer = setTimeout(done, left, undefined);
        }),
      ]);
      clearTimeout(timer);
      const at = answer.handled;
      answer.handled += 1;
      if (!outcome) {
        answer.failures.push({ at, message: "timed out" });
        break;
      }
      if (!outcome.ok) answer.failures.push({ at, message: outcome.message });
    }
    return { ok: true, value: answer };
  }

  async function handle(
    message: CallMessage,
    on: number,
    steering?: AbortController,
  ): Promise<Outcome> {
    const { id, actor, deadlineMs, body } = message;
    if (body.kind === "start") {
      const { reason, from, update } = body;
      return start(
        id,
        actor,
        deadlineMs,
        reason === "updated" || reason === "rolledBack"
          ? { reason, from: from! }
          : { reason },
        on,
        update,
      );
    }
    // With nothing running there is nothing to stop, and a stop under way
    // answers for this one too. Neither waits for a start.
    if (body.kind === "stop" && !running) {
      return stopping ?? { ok: true };
    }
    const arrived = Date.now();
    const started = await within(afterStart, deadlineMs);
    if (on !== connection)
      return failureOf("The connection to the core has gone");
    const left = deadlineMs - (Date.now() - arrived);
    if (!started || left <= 0) {
      return failureOf(`${appId} had not started in time`);
    }
    switch (body.kind) {
      case "stop":
        return stop(left, { reason: body.reason });
      case "action":
        return action(message, left, body.action, body.input);
      case "driver":
        return driverCall(message, left, body.hook, body.params);
      case "request":
        if (steering!.signal.aborted)
          return failureOf("The turn has ended", "turn_ended");
        return request(message, left, body.request, steering!);
      case "uninstall":
        return uninstall(message, left);
      case "event":
        return deliver(id, left, body.event, on);
      case "events":
        return deliverEach(
          id,
          left,
          body.events,
          body.eachMs,
          on,
          steering!.signal,
        );
    }
  }

  return {
    /** Ends a request's signal or an event batch after its current event. */
    end(call: string) {
      callsUnderWay.get(call)?.abort();
    },

    /**
     * Takes one call from the core, and answers it whenever it ends, on the
     * connection it came by.
     */
    take(
      message: CallMessage,
      answer: (outcome: Outcome) => void = (outcome) =>
        options.answer(message.id, outcome),
    ) {
      const steering =
        message.body.kind === "request" || message.body.kind === "events"
          ? new AbortController()
          : undefined;
      if (steering) callsUnderWay.set(message.id, steering);
      void handle(message, connection, steering)
        .catch((error: unknown) => failureOf(error))
        .finally(() => {
          if (steering && callsUnderWay.get(message.id) === steering) {
            callsUnderWay.delete(message.id);
          }
        })
        .then(answer);
    },

    /**
     * The connection to the core has gone, with every call on it: what they
     * left open rolls back, and nothing of theirs reaches the next core, whose
     * calls may have the same ids. An app with a resume goes on, to resume
     * when that core calls its start; any other stops as for a restart, and
     * starts again then. Whether it stopped, or went on, within `capMs`
     * without failing.
     */
    async lost(capMs: number) {
      const deadline = Date.now() + capMs;
      connection += 1;
      // Release calls waiting for this connection's start so they can end too.
      opened();
      afterStart = new Promise<void>((open) => (opened = open));
      for (const scope of open) scope.call.end();
      open.clear();
      // Its requests and event batches end with the connection that brought them.
      for (const steering of callsUnderWay.values()) steering.abort();
      callsUnderWay.clear();
      // A start the core no longer waits for finishes first, so the stop that
      // follows finds what it set going.
      if (starting && !(await within(starting, capMs))) return false;
      // One that can resume goes on. Until the next core starts it, its calls
      // fail, and those of its start context name no call of the next core's.
      if (running && app.resume) {
        running.lifetime.id = "";
        suspended = true;
        return true;
      }
      return stopWithin(deadline - Date.now());
    },

    /**
     * The next core is there. One that went on to resume stops if that core
     * hasn't started it within `withinMs`, as when it keeps the app stopped,
     * giving its stop `capMs`.
     */
    resumesWithin(withinMs: number, capMs: number, failed: () => void) {
      if (!suspended) return;
      clearTimeout(resumeTimer);
      const on = connection;
      resumeTimer = setTimeout(() => {
        if (!suspended || on !== connection) return;
        suspended = false;
        void stopWithin(capMs).then((isStopped) => {
          if (!isStopped) failed();
        });
      }, withinMs);
    },

    // A stop nobody called for, as when the container is stopped: its hook is a
    // courtesy, given `capMs` before the process goes.
    async shutdown(capMs: number) {
      clearTimeout(resumeTimer);
      const stopped = running ? stop(capMs, { reason: "shutdown" }) : stopping;
      if (stopped) {
        await within(stopped, capMs);
      }
    },
  };
}
