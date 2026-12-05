import {
  aiAssistantPermission,
  assistantAppId,
  isActionError,
  turnLimits,
  type Actor,
  type ModelSourceShown,
  type AssistantRequest,
  type AssistantRequestInput,
  type RequestContext,
  type RequestEnd,
  type RequestEvent,
  type RequestReply,
  type Language,
} from "@meetsanctum/app-sdk";
import { randomUUID } from "node:crypto";

import type { ActivityAuthor } from "../activity/activity.js";
import type { TurnOpener } from "../agents/assistants.js";
import { createAgentLimiter } from "../agents/limits.js";
import type { Turn } from "../models/turns.js";
import { appStateOf } from "./app-info.js";
import type { ToolRecorder } from "./contexts.js";
import { ActionCallError, TimedOut, withTimeout } from "./errors.js";
import type { InstalledApp } from "./installed.js";
import {
  createRequestWindows,
  windowLimits,
  type Exchange,
} from "./request-window.js";

// A request, typed on a client or said to a smart speaker, runs the
// Assistant's handler within a turn for whoever asked. The reply goes back as
// soon as the handler gives it. The turn and its admission slot stay open
// until the handler finishes or its time is up.
//
// Each request belongs to a conversation, its thread, by an id the core
// gives: a client sends the id it was given to go on in the same thread,
// and a smart speaker's request stays in the speaker's thread while it is
// asked again within 2 minutes. A newer request in a thread takes over from
// one still running: that one's turn ends, its signal aborts and its later
// calls are refused `turn_ended`. Its tool calls under way can't be pulled
// back, so the newer one waits up to 2 s for them to settle, and gets it in
// `earlier` with the thread's other recent exchanges (request-window.ts).
// Limits count by the client or speaker that asked, its key.
//
// What happens to a request goes out as it happens, to every screen, as its
// events: taken, asking the AI model, still working after 5 s, acting, the
// reply and, last, how it ended.

/** How long a newer request waits for the tool calls of the one it ends. */
export const settleWithinMs = 2_000;

/** How long a smart speaker's thread waits for its next request. */
export const speakerThreadMs = 2 * 60_000;

/** How long a request runs without a reply before it says it's working. */
export const workingAfterMs = 5_000;

/** A request as whoever asked hands it in, before the core gives its thread. */
export type AskedRequest = AssistantRequestInput extends infer Asked
  ? Asked extends AssistantRequestInput
    ? Omit<Asked, "thread">
    : never
  : never;

/** A request to take, for whoever asked. */
export type RequestToStart = {
  actor: TurnOpener;
  // Its client's id, or its smart speaker's device id.
  key: string;
  // The thread it goes on in, by the id the core gave; a new one if none.
  thread?: string;
  // Age a spoken request's history from its wake time.
  heardAt?: number;
  // When its 5 s before "still working" start: when a spoken request
  // stopped being heard, else now.
  workingFrom?: number;
  who: ActivityAuthor;
  asked: AskedRequest;
  // Checks, just before it runs, that whoever asked may still.
  check?: () => void;
  // A speaker stopped or a newer wake took over before the next ask.
  signal?: AbortSignal;
  // The handler's turn may outlast its reply.
  onTurnStarted?: (finished: Promise<void>) => void;
  // Its turn starts doing what was asked for the first time.
  onActing?: () => void;
};

/** A request the core has taken, and the reply it will resolve with. */
export type StartedRequest = {
  request: string;
  thread: string;
  /**
   * The Assistant's reply, or null when it gave none or a newer request in
   * its thread took over. A failure before a spoken reply is handed back to
   * the speaker, and an unavailable Assistant fails either.
   */
  reply: Promise<RequestReply | null>;
};

type Run = {
  id: string;
  thread: string;
  // Its client's id, or its smart speaker's device id.
  device: string;
  // Why it ended before its handler was done, where something ended it.
  why?: RequestEnd;
  // How it ended, once it has.
  endedWith?: RequestEnd;
  // Aborts when a newer request takes over, the deadline expires, or the
  // Assistant stops.
  steering: AbortController;
  // Its turn's calls are refused from here on.
  ended: boolean;
  // Its handler is done, by itself or as its turn ended.
  finished: boolean;
  exchange?: Exchange;
  discarded?: true;
  previous?: Run;
  slot?: { done: () => void };
  // Its tool calls under way.
  tools: Set<Promise<void>>;
  settling?: Promise<void>;
  // Settles once its slot is free.
  done: Promise<void>;
};

type RequestFailure = { error: unknown };

function delay(ms: number) {
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((done) => {
    timer = setTimeout(done, ms);
    timer.unref();
  });
  return { waited, clear: () => clearTimeout(timer) };
}

export function createRequests(options: {
  installed: ReadonlyMap<string, InstalledApp>;
  accepts: (entry: InstalledApp) => boolean;
  arrives: (entry: InstalledApp, signal: AbortSignal) => Promise<boolean>;
  contextFor: (
    entry: InstalledApp,
    actor: Actor,
    scope: { readonly ended: boolean },
    within: {
      withinMs: number;
      turn: Turn;
      reply: (reply: RequestReply) => void;
      recordTool: ToolRecorder;
      onActing?: () => void;
      opener: TurnOpener;
      language: Language;
    },
  ) => RequestContext;
  coreOf: (ctx: RequestContext) => {
    replyRequest(reply: RequestReply): Promise<void>;
  };
  turnFor: (entry: InstalledApp, who: ActivityAuthor) => Turn;
  // The home's AI model as apps see it, which decides how far back a
  // request's earlier exchanges go.
  source: () => ModelSourceShown | null;
  track: <T>(entry: InstalledApp, call: Promise<T>) => Promise<T>;
  // What happens to a request, for every screen.
  announce?: (thread: string, request: string, event: RequestEvent) => void;
  log: (message: string) => void;
  now?: () => number;
}) {
  const { installed, accepts } = options;
  const now = options.now ?? Date.now;
  let closed = false;
  // Leave room for other clients and speakers when one has a request under
  // way. A client may have two at once, so a request left running in one
  // conversation doesn't hold back one in the next.
  const limiter = createAgentLimiter({
    agentPerMinute: 12,
    homePerMinute: 60,
    agentAtOnce: 2,
    homeAtOnce: 4,
  });
  const windows = createRequestWindows({ now: () => new Date(now()) });
  let historyGeneration = 0;
  // The request of each thread, running or about to.
  const runs = new Map<string, Run>();
  // Every request until it's gone, by its id, for Stop.
  const byId = new Map<string, Run>();
  // Each smart speaker's thread, and when it was last asked.
  const speakerThreads = new Map<string, { thread: string; at: number }>();

  function announce(run: Run, event: RequestEvent) {
    try {
      options.announce?.(run.thread, run.id, event);
    } catch {
      options.log("apps: a request's event could not go out");
    }
  }

  function recentSpeakerThread(key: string, heardAt: number) {
    const last = speakerThreads.get(key);
    if (last && heardAt >= last.at && heardAt - last.at <= speakerThreadMs) {
      return last.thread;
    }
  }

  // Why a request ended, from what its handler or its wait ended with.
  function endOf(run: Run, failure?: RequestFailure): RequestEnd {
    if (run.why) return run.why;
    if (!failure) return "done";
    const { error } = failure;
    if (error instanceof TimedOut) return "timed_out";
    if (error instanceof ActionCallError) {
      if (error.code === "turn_ended") return "taken_over";
      if (error.code === "unavailable" || error.code === "limited") {
        return error.code;
      }
    }
    return "failed";
  }

  // Every window goes, including what a request still waiting would have
  // added.
  function clearWindows() {
    historyGeneration += 1;
    windows.clear();
  }

  // The Assistant or the core stops: its requests end, and every window goes.
  function stopRequests() {
    clearWindows();
    for (const run of runs.values()) {
      endRun(run, new ActionCallError("unavailable"));
    }
  }

  function canAnswer(entry: InstalledApp) {
    const state = appStateOf(entry);
    return (
      state !== "off" &&
      state !== "paused" &&
      entry.app.requests !== undefined &&
      entry.granted.includes(aiAssistantPermission)
    );
  }

  // Ends a run before its handler is done: its calls are refused from now,
  // and its handler hears it through its signal.
  function endRun(run: Run, reason: ActionCallError) {
    if (run.steering.signal.aborted) return;
    run.ended = true;
    if (reason.code === "turn_ended" && run.exchange && !run.finished) {
      run.exchange.cutOff = true;
    }
    run.steering.abort(reason);
  }

  // Ends a thread's requests and forgets them: the model changed, access to
  // AI tools shrank or the speaker went, so none was taken over.
  function discardRuns(head: Run | undefined, device?: string) {
    for (let run = head; run; run = run.previous) {
      if (device !== undefined && run.device !== device) continue;
      run.discarded = true;
      run.why ??= "unavailable";
      endRun(run, new ActionCallError("turn_ended"));
    }
  }

  // A newer request gives the older one's tools up to 2 s to settle.
  function toolsSettled(run: Run) {
    return (run.settling ??= (async () => {
      if (run.tools.size === 0) return;
      const { waited, clear } = delay(settleWithinMs);
      await Promise.race([Promise.allSettled([...run.tools]), waited]);
      clear();
    })());
  }

  function dispatch(
    entry: InstalledApp,
    run: Run,
    exchange: Exchange,
    request: {
      actor: TurnOpener;
      who: ActivityAuthor;
      asked: AssistantRequest;
      onActing?: () => void;
    },
    clearWorking: () => void,
  ) {
    const app = entry.app;
    const { signal } = run.steering;
    const opened = options.turnFor(entry, request.who);
    // A reply comes from the model when its last answer ended in words, or
    // in the loop's own `ask` tool, whose question may come with no answers
    // to pick: either way a speaker's follow-up goes to open speech.
    let handle: string | undefined;
    let hasText = false;
    let askedBack = false;
    let modelAnswered = false;
    let asking = false;
    const turn: Turn = {
      ...opened,
      open(question, watch) {
        if (!asking && !run.ended) {
          const model = options.source()?.model;
          if (model) {
            asking = true;
            announce(run, { kind: "asking", model });
          }
        }
        handle = opened.open(question, watch);
        hasText = false;
        askedBack = false;
        modelAnswered = false;
        return handle;
      },
      async read(answerHandle, after) {
        const pieces = await opened.read(answerHandle, after);
        if (answerHandle === handle) {
          for (const piece of pieces) {
            if (piece.type === "text") hasText ||= piece.text.trim() !== "";
            else if (piece.type === "tool" && piece.name === "ask") {
              askedBack = true;
            } else if (piece.type === "end") {
              modelAnswered =
                (piece.stop === "done" && hasText) ||
                (piece.stop === "tool" && askedBack);
            }
          }
        }
        return pieces;
      },
    };
    let resolveReply!: (answer: RequestReply | null) => void;
    let rejectReply!: (error: unknown) => void;
    const replied = new Promise<RequestReply | null>((resolve, reject) => {
      resolveReply = resolve;
      rejectReply = reject;
    });
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
    let answered = false;
    let acting = false;
    // A speaker is no actor, so the Assistant's other calls are its own;
    // its tools act for the speaker.
    const opener = request.actor;
    const ctx = options.contextFor(
      entry,
      opener.kind === "device" ? { kind: "app", id: assistantAppId } : opener,
      {
        get ended() {
          return run.ended;
        },
      },
      {
        withinMs: turnLimits.turnMs,
        turn,
        opener,
        language: request.asked.language,
        reply(answer) {
          if (answered) throw new Error("A request is answered once");
          answered = true;
          windows.reply(
            exchange,
            answer.text,
            modelAnswered || answer.ask !== undefined,
          );
          clearWorking();
          announce(run, { kind: "reply", reply: answer });
          resolveReply(answer);
        },
        onActing() {
          if (acting || run.ended) return;
          acting = true;
          announce(run, { kind: "acting" });
          request.onActing?.();
        },
        recordTool(name, input) {
          const answer = windows.tool(exchange, name, input);
          let settle!: () => void;
          const underWay = new Promise<void>((done) => (settle = done));
          run.tools.add(underWay);
          return (given) => {
            answer(given);
            run.tools.delete(underWay);
            settle();
          };
        },
      },
    );
    const core = options.coreOf(ctx);
    const work = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return app.requests!(ctx, {
        ...request.asked,
        signal,
        reply: (answer) => core.replyRequest(answer),
      });
    });
    const running = options.track(
      entry,
      withTimeout(Promise.race([work, aborted]), turnLimits.turnMs),
    );

    function finish(failure?: RequestFailure) {
      const error = failure?.error;
      const interrupted = signal.aborted;
      run.finished = true;
      run.ended = true;
      if (error instanceof TimedOut) {
        run.why ??= "timed_out";
        endRun(run, new ActionCallError("turn_ended"));
      }
      run.endedWith = endOf(run, failure);
      try {
        turn.end();
      } catch {
        options.log(`apps: ${assistantAppId} could not close a request's turn`);
      } finally {
        if (
          (error instanceof ActionCallError && error.code === "unavailable") ||
          (failure && opener.kind === "device" && !interrupted)
        ) {
          rejectReply(error);
        } else {
          resolveReply(null);
        }
        if (
          failure &&
          !isActionError(error) &&
          !(error instanceof ActionCallError)
        ) {
          const reason = error instanceof TimedOut ? "timed out" : "failed";
          options.log(`apps: ${assistantAppId} request ${reason}`);
        }
      }
    }

    return {
      reply: replied,
      finished: running.then(
        () => finish(),
        (error: unknown) => finish({ error }),
      ),
    };
  }

  const api = {
    /**
     * Stops new requests and ends those under way, releasing callers before
     * the HTTP server closes. The windows go with them.
     */
    close() {
      closed = true;
      stopRequests();
    },

    /**
     * The Assistant stops: paused, restarted, removed or without its
     * permission. Its requests end and every thread's window goes.
     */
    stopped(entry: InstalledApp) {
      if (entry.app.id !== assistantAppId) return;
      stopRequests();
    },

    /**
     * The model changed or access to AI tools shrank: end requests under
     * way and drop every window.
     */
    revoke() {
      clearWindows();
      for (const head of runs.values()) discardRuns(head);
    },

    /**
     * A smart speaker went: its requests under way end and its windows go.
     */
    forget(key: string) {
      speakerThreads.delete(key);
      for (const run of runs.values()) discardRuns(run, key);
      windows.dropSpeaker(key);
    },

    /** Whether the Assistant is there to answer requests now. */
    answers() {
      const entry = installed.get(assistantAppId);
      return !closed && entry !== undefined && canAnswer(entry);
    },

    /**
     * Picks the speaker's thread at its wake, for recognition and dispatch.
     */
    speakerConversation(key: string, heardAt = now()) {
      const entry = installed.get(assistantAppId);
      const thread = recentSpeakerThread(key, heardAt);
      return {
        thread: thread ?? randomUUID(),
        followsModel:
          thread !== undefined &&
          entry !== undefined &&
          windows.followsModel(
            thread,
            entry.runId,
            windowLimits.withProviderMs,
            heardAt,
          ),
      };
    },

    /** Whether a request from a client or speaker is within its limits now. */
    hasRoom(key: string) {
      return limiter.hasRoom(key);
    },

    /**
     * Ends a request under way, as someone pressed Stop: what it already
     * sent to a device stays sent. Whether it was still running.
     */
    stop(id: string) {
      const run = byId.get(id);
      if (!run || run.ended) return false;
      run.why = "stopped";
      endRun(run, new ActionCallError("turn_ended"));
      return true;
    },

    /**
     * Takes a request for whoever asked and runs it, in the thread it names
     * or a new one. It refuses at once when the Assistant isn't there or
     * the asker's limit a minute is used up; what happens after goes out
     * as its events, and its reply resolves `reply`.
     */
    start(request: RequestToStart): StartedRequest {
      if (closed) throw new ActionCallError("unavailable");
      const entry = installed.get(assistantAppId);
      if (!entry || !canAnswer(entry)) {
        throw new ActionCallError("unavailable");
      }
      const device = request.key;
      if (limiter.takeRequest(device)) throw new ActionCallError("limited");
      const heardAt = request.heardAt ?? now();
      const thread =
        request.thread ??
        (request.asked.from.kind === "speaker"
          ? recentSpeakerThread(device, heardAt)
          : undefined) ??
        randomUUID();
      const asked = { ...request.asked, thread } as AssistantRequestInput;

      let release!: () => void;
      const run: Run = {
        id: randomUUID(),
        thread,
        device,
        steering: new AbortController(),
        ended: false,
        finished: false,
        tools: new Set(),
        done: new Promise<void>((done) => (release = done)),
      };
      byId.set(run.id, run);
      announce(run, {
        kind: "taken",
        text: asked.text,
        how: asked.how,
        from: asked.from,
        at: new Date(now()).toISOString(),
      });
      const reply = runRequest(
        entry,
        run,
        { ...request, asked },
        heardAt,
        release,
      );
      return { request: run.id, thread, reply };
    },

    /** Takes a request and resolves with its reply, as `start` does. */
    async ask(request: RequestToStart) {
      return api.start(request).reply;
    },
  };
  return api;

  async function runRequest(
    entry: InstalledApp,
    run: Run,
    request: Omit<RequestToStart, "asked"> & { asked: AssistantRequestInput },
    heardAt: number,
    release: () => void,
  ): Promise<RequestReply | null> {
    const { device, thread } = run;
    const generation = historyGeneration;
    const { signal } = run.steering;
    const previous = runs.get(thread);
    const speaker = request.asked.from.kind === "speaker" ? device : undefined;
    const interrupt = () => {
      if (!signal.aborted && request.signal?.reason === "unavailable") {
        run.why = "unavailable";
      }
      endRun(run, new ActionCallError("turn_ended"));
    };
    request.signal?.addEventListener("abort", interrupt, { once: true });
    if (request.signal?.aborted) interrupt();

    // "Still working" once it has gone 5 s without a reply.
    let working: NodeJS.Timeout | undefined = setTimeout(
      () => {
        working = undefined;
        if (!run.ended) announce(run, { kind: "working" });
      },
      Math.max(0, (request.workingFrom ?? now()) + workingAfterMs - now()),
    );
    working.unref();
    const clearWorking = () => {
      clearTimeout(working);
      working = undefined;
    };

    let dispatched = false;
    let failure: RequestFailure | undefined;
    const leave = () => {
      clearWorking();
      run.slot?.done();
      request.signal?.removeEventListener("abort", interrupt);
      const remove = () => {
        if (runs.get(thread) === run) runs.delete(thread);
        byId.delete(run.id);
      };
      if (run.tools.size > 0) void toolsSettled(run).then(remove);
      else remove();
      announce(run, {
        kind: "ended",
        why: run.endedWith ?? endOf(run, failure),
      });
      release();
    };

    // Taken over before it ran: kept for the next request, unanswered.
    const steeredFirst = () => {
      const reason: unknown = signal.reason;
      if (!(reason instanceof ActionCallError)) throw reason;
      if (reason.code !== "turn_ended") throw reason;
      if (
        run.slot !== undefined &&
        !run.discarded &&
        run.why === undefined &&
        generation === historyGeneration
      ) {
        windows.begin(
          thread,
          entry.runId,
          request.asked.text,
          undefined,
          heardAt,
          speaker,
        ).exchange.cutOff = true;
      }
      run.endedWith = endOf(run, { error: reason });
      return null;
    };

    try {
      if (signal.aborted) return steeredFirst();
      const admitted = limiter.begin(device, previous?.slot);
      if (!("done" in admitted)) throw new ActionCallError("limited");
      run.slot = admitted;
      run.previous = previous;
      runs.set(thread, run);
      if (speaker !== undefined)
        speakerThreads.set(speaker, { thread, at: heardAt });

      if (previous) {
        endRun(previous, new ActionCallError("turn_ended"));
        await toolsSettled(previous);
        await previous.done;
        run.previous = undefined;
      }
      if (signal.aborted) return steeredFirst();

      if (!accepts(entry)) {
        const arrived = await options.arrives(entry, signal);
        if (signal.aborted) return steeredFirst();
        if (!arrived) throw new ActionCallError("unavailable");
      }
      if (
        installed.get(assistantAppId) !== entry ||
        !canAnswer(entry) ||
        !accepts(entry)
      ) {
        throw new ActionCallError("unavailable");
      }
      request.check?.();
      // An online provider gets earlier exchanges only for a follow-up.
      const { exchange, earlier } = windows.begin(
        thread,
        entry.runId,
        request.asked.text,
        options.source()?.inHome === false
          ? windowLimits.withProviderMs
          : windowLimits.ms,
        request.heardAt,
        speaker,
      );
      run.exchange = exchange;
      const { reply, finished } = dispatch(
        entry,
        run,
        exchange,
        { ...request, asked: { ...request.asked, earlier } },
        clearWorking,
      );
      dispatched = true;
      void finished.then(leave, leave);
      request.onTurnStarted?.(run.done);
      return await reply;
    } catch (error) {
      failure = { error };
      throw error;
    } finally {
      if (!dispatched) leave();
    }
  }
}
