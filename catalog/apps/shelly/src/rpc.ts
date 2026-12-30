import { randomBytes } from "node:crypto";

import { answerOf, challengeOf, type Challenge } from "./digest.js";

// One WebSocket to a Shelly device, at ws://<address>/rpc, carrying
// JSON-RPC both ways: calls Sanctum makes, each with an id and answered
// once, and what the device sends of itself unasked (NotifyStatus,
// NotifyFullStatus, NotifyEvent), which it sends only to a client that has
// made a call naming itself as `src`. A call that isn't answered in time
// ends the socket: a device that stops answering one call won't answer the
// next. A session that ends is over at once, whatever its socket still
// does: a socket to a device that stopped answering can take minutes to
// close.

/** It didn't connect, or stopped answering. */
export class Unreachable extends Error {}
/** It has a password, and Sanctum has none for it. */
export class PasswordNeeded extends Error {}
/** It has a password, and refused the one Sanctum has. */
export class WrongPassword extends Error {}
/** It answered a call with an error of its own. */
export class ShellyError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** What a device sends unasked. */
export type Notification = {
  method: string;
  params: Record<string, unknown>;
};

export type Session = {
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  close(): void;
  /**
   * Settles once it has ended: with why, as "It stopped answering", or
   * with null where it was closed on purpose.
   */
  closed: Promise<string | null>;
};

type Pending = {
  method: string;
  params: Record<string, unknown> | undefined;
  answered?: string;
  // Answers sent to challenges, at most two: a second for a stale one.
  tries: number;
  resolve(result: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
};

type Opening = {
  url: string;
  password: string | null;
  /** How long it may take to open, and to answer each call, in ms. */
  answerMs: number;
  notified(notification: Notification): void;
};

/** A try that fails sooner was turned away; later, nothing answered it. */
const silentMs = 1_000;

/**
 * Opens a socket to a device, resolving once it's open. A device on weak
 * Wi-Fi goes silent for seconds at a time, and Node gives up on connecting
 * after about ten: one that didn't answer is tried again for as long as it
 * may take to open.
 */
export async function openSession(options: Opening): Promise<Session> {
  const until = Date.now() + options.answerMs;
  for (;;) {
    const since = Date.now();
    try {
      return await openOnce(options, until - since);
    } catch (error) {
      const now = Date.now();
      if (now - since < silentMs || now >= until) throw error;
    }
  }
}

function openOnce(options: Opening, withinMs: number): Promise<Session> {
  const { url, password, answerMs } = options;
  // Its name to the device, which sends its notifications to it.
  const src = `sanctum-${randomBytes(4).toString("hex")}`;
  const pending = new Map<number, Pending>();
  let next = 1;
  let challenge: Challenge | null = null;
  let count = 0;
  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (error) {
    return Promise.reject(new Unreachable(String(error)));
  }

  let closedNow: (reason: string | null) => void;
  const closed = new Promise<string | null>((resolve) => (closedNow = resolve));
  let ended = false;

  // Over now: its calls fail, what still arrives is dropped, and the socket
  // is asked to close.
  function end(reason: string, onPurpose = false) {
    if (ended) return;
    ended = true;
    for (const id of [...pending.keys()]) finish(id, new Unreachable(reason));
    closedNow(onPurpose ? null : reason);
    socket.close();
  }

  function send(id: number, call: Pending) {
    const frame: Record<string, unknown> = { id, src, method: call.method };
    if (call.params) frame.params = call.params;
    if (challenge && password !== null) {
      count += 1;
      frame.auth = answerOf(challenge, password, count);
      call.answered = challenge.nonce;
      call.tries += 1;
    }
    socket.send(JSON.stringify(frame));
  }

  function settle(id: number, result: { result?: unknown; error?: unknown }) {
    const call = pending.get(id);
    if (!call) return;
    const error = result.error as { code?: unknown; message?: unknown };
    if (error && typeof error === "object") {
      if (error.code === 401) {
        const asked = challengeOf(error.message);
        if (asked && password === null) {
          finish(id, new PasswordNeeded("It has a password"));
          return;
        }
        // Refused under this very challenge, and not for its age, or
        // twice: the password is wrong.
        if (
          asked &&
          call.tries < 2 &&
          (call.answered !== asked.nonce || asked.stale)
        ) {
          challenge = asked;
          count = 0;
          send(id, call);
          return;
        }
        finish(id, new WrongPassword("It refused the password"));
        return;
      }
      finish(
        id,
        new ShellyError(
          typeof error.code === "number" ? error.code : 0,
          typeof error.message === "string" ? error.message : "It refused",
        ),
      );
      return;
    }
    pending.delete(id);
    clearTimeout(call.timer);
    call.resolve(result.result);
  }

  function finish(id: number, error: Error) {
    const call = pending.get(id);
    if (!call) return;
    pending.delete(id);
    clearTimeout(call.timer);
    call.reject(error);
  }

  const session: Session = {
    call(method, params) {
      return new Promise((resolve, reject) => {
        if (ended || socket.readyState !== WebSocket.OPEN) {
          reject(new Unreachable("It isn't connected"));
          return;
        }
        const id = next++;
        const call: Pending = {
          method,
          params,
          tries: 0,
          resolve,
          reject,
          timer: setTimeout(() => {
            finish(id, new Unreachable(`It didn't answer ${method}`));
            end("It stopped answering");
          }, answerMs),
        };
        pending.set(id, call);
        send(id, call);
      });
    },
    close() {
      end("It was closed", true);
    },
    closed,
  };

  return new Promise((resolve, reject) => {
    const opening = setTimeout(() => {
      reject(new Unreachable("It didn't connect"));
      end("It didn't connect");
    }, withinMs);
    socket.onopen = () => {
      clearTimeout(opening);
      resolve(session);
    };
    socket.onerror = () => {
      clearTimeout(opening);
      reject(new Unreachable("It didn't connect"));
    };
    socket.onclose = () => {
      clearTimeout(opening);
      reject(new Unreachable("It closed the connection"));
      end("It closed the connection");
    };
    socket.onmessage = (message) => {
      if (ended) return;
      let frame: unknown;
      try {
        frame = JSON.parse(String(message.data));
      } catch {
        return;
      }
      if (typeof frame !== "object" || frame === null) return;
      const { id, method, params } = frame as Record<string, unknown>;
      if (typeof id === "number") {
        settle(id, frame as { result?: unknown; error?: unknown });
      } else if (
        typeof method === "string" &&
        typeof params === "object" &&
        params !== null
      ) {
        options.notified({ method, params: params as Record<string, unknown> });
      }
    };
  });
}
