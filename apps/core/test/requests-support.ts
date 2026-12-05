import {
  aiAssistantPermission,
  assistantAppId,
  type AppDefinition,
  type ModelSourceShown,
  type RequestContext,
  type RequestEvent,
} from "@meetsanctum/app-sdk";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";

import type { ToolRecorder } from "../src/app-host/contexts.js";
import type { InstalledApp } from "../src/app-host/installed.js";
import { createRequests } from "../src/app-host/requests.js";
import type { Turn } from "../src/models/turns.js";

// The core's requests to Sanctum's Assistant on their own, with a fake
// Assistant entry and turn, for tests with fake timers.

/** An event as it went out, with its request and thread. */
export type Announced = {
  thread: string;
  request: string;
  event: RequestEvent;
};

export function setUp(
  handler: NonNullable<AppDefinition["requests"]>,
  {
    source = () => null,
    ...overrides
  }: Partial<Parameters<typeof createRequests>[0]> & {
    // The source the turn's answers come from.
    source?: () => ModelSourceShown | null;
  } = {},
) {
  const app = { id: assistantAppId, name: "Assistant", requests: handler };
  const entry = {
    app,
    granted: [aiAssistantPermission],
    manifest: { permissions: [] },
    supervision: { phase: "running" },
  } as unknown as InstalledApp;
  const turn = {
    open: vi.fn<Turn["open"]>().mockReturnValue("answer"),
    read: vi.fn<Turn["read"]>(),
    cancel: vi.fn<Turn["cancel"]>(),
    end: vi.fn<Turn["end"]>(),
    source: vi.fn<Turn["source"]>(() => source()),
  } satisfies Turn;
  type Options = Parameters<typeof createRequests>[0];
  const contexts = new WeakMap<RequestContext, ReturnType<Options["coreOf"]>>();
  const recorders = new WeakMap<RequestContext, ToolRecorder>();
  const acting = new WeakMap<RequestContext, () => void>();
  const turns = new WeakMap<RequestContext, Turn>();
  const log = vi.fn<(message: string) => void>();
  const announced: Announced[] = [];
  const arrives = vi.fn<Options["arrives"]>().mockResolvedValue(true);
  let historyKey = randomUUID();
  const requests = createRequests({
    history: {
      key: () => historyKey,
      revoke: () => {
        historyKey = randomUUID();
      },
    },
    installed: new Map([[assistantAppId, entry]]),
    accepts: () => true,
    arrives,
    contextFor(
      _entry,
      actor,
      scope,
      { reply, progress, recordTool, turn, onActing },
    ) {
      const context = { appId: assistantAppId, actor } as RequestContext;
      contexts.set(context, {
        async replyRequest(answer) {
          if (scope.ended) throw new Error("This call has ended");
          reply(answer);
        },
        async progressRequest(steps) {
          if (scope.ended) throw new Error("This call has ended");
          progress(steps);
        },
      });
      recorders.set(context, recordTool);
      if (onActing) acting.set(context, onActing);
      turns.set(context, turn);
      return context;
    },
    coreOf: (ctx) => contexts.get(ctx)!,
    turnFor: () => turn,
    track: (_entry, call) => call,
    announce: (thread, request, event) =>
      announced.push({ thread, request, event }),
    log,
    ...overrides,
  });
  // Each client goes on in the thread its first request started, as a chat
  // does.
  const threads = new Map<string, string>();
  const ask = async (clientId = "tablet", check = () => {}) => {
    const started = requests.start({
      actor: { kind: "client", id: clientId },
      key: clientId,
      thread: threads.get(clientId),
      who: { clientId },
      asked: {
        text: "Hello",
        language: "en",
        how: "typed",
        room: null,
        from: { kind: "client", name: "Tablet" },
      },
      check,
    });
    threads.set(clientId, started.thread);
    return started.reply;
  };
  // A smart speaker's request, in the speaker's thread.
  const speak = async (
    speaker = "speaker",
    heardAt?: number,
    thread?: string,
  ) =>
    requests.start({
      actor: { kind: "device", id: speaker },
      key: speaker,
      heardAt,
      thread,
      who: { actor: `speaker:${speaker}` },
      asked: {
        text: "Hello",
        language: "en",
        how: "spoken",
        room: null,
        from: { kind: "speaker", name: "Speaker" },
      },
    }).reply;
  return {
    ask,
    speak,
    announced,
    requests,
    close: requests.close,
    arrives,
    entry,
    log,
    turn,
    record: (ctx: RequestContext) => recorders.get(ctx)!,
    turnOf: (ctx: RequestContext) => turns.get(ctx)!,
    // Its first change goes to a device.
    act: (ctx: RequestContext) => acting.get(ctx)?.(),
  };
}
