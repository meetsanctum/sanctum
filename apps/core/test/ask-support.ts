import type {
  LiveRequest,
  RequestEnd,
  RequestReply,
} from "@meetsanctum/app-sdk";

import { openLive } from "./devices-support.js";
import { post, type TestCore } from "./support.js";

// Typed requests as a screen makes them: /api/assistant/ask answers at once
// with the request's id and its thread's, and the rest comes over
// /api/live as the request's events.

export type Asked = Awaited<ReturnType<typeof askAssistant>>;

/** Every request event a live connection has heard, in order. */
export function requestEvents(messages: { type: string }[], request?: string) {
  return (messages as LiveRequest[]).filter(
    (message) =>
      message.type === "request" &&
      (request === undefined || message.request === request),
  );
}

/**
 * Asks, and waits until the request replied or ended: `reply` is the
 * reply's words, or null when it ended without one.
 */
export async function askAssistant(
  core: TestCore,
  token: string,
  body: { text?: unknown; thread?: string } | unknown,
  {
    until = "reply",
    onStarted,
  }: {
    // Whether to wait for its reply, or for it to end.
    until?: "reply" | "ended";
    // Hears its ids as soon as the core took it.
    onStarted?: (started: { request: string; thread: string }) => void;
  } = {},
) {
  const live = await openLive(core, token);
  try {
    const response = await post(core, "/api/assistant/ask", body, { token });
    if (response.statusCode !== 200) {
      return {
        response,
        request: undefined,
        thread: undefined,
        reply: undefined,
        answer: undefined,
        ended: undefined,
        events: [],
      };
    }
    const { request, thread } = response.json() as {
      request: string;
      thread: string;
    };
    onStarted?.({ request, thread });
    const finished = (message: LiveRequest) =>
      message.event.kind === "ended" ||
      (until === "reply" && message.event.kind === "reply");
    await new Promise<void>((resolve) => {
      const check = () => {
        if (requestEvents(live.messages, request).some(finished)) {
          live.socket.off("message", check);
          resolve();
        }
      };
      live.socket.on("message", check);
      check();
    });
    const events = requestEvents(live.messages, request).map(
      (message) => message.event,
    );
    const replied = events.find((event) => event.kind === "reply");
    const answer: RequestReply | null =
      replied?.kind === "reply" ? replied.reply : null;
    const end = events.find((event) => event.kind === "ended");
    return {
      response,
      request,
      thread,
      reply: answer?.text ?? null,
      answer,
      ended: end?.kind === "ended" ? (end.why as RequestEnd) : undefined,
      events,
    };
  } finally {
    live.socket.terminate();
  }
}

/**
 * A screen that goes on in one conversation, as a chat does once opened:
 * its first request starts a thread, and the rest go on in it.
 */
export function chatOn(core: TestCore, token: string) {
  let thread: string | undefined;
  return async (
    text: string,
    options: Parameters<typeof askAssistant>[3] = {},
  ) => {
    const asked = await askAssistant(
      core,
      token,
      { text, thread },
      {
        ...options,
        onStarted(started) {
          thread ??= started.thread;
          options.onStarted?.(started);
        },
      },
    );
    return { ...asked, statusCode: asked.response.statusCode };
  };
}
