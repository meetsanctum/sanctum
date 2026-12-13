import { light, pressCaptureDurationMs } from "@meetsanctum/app-sdk";
import {
  frameBridge,
  deviceKindsOf,
  isFrameHello,
  type AppClient,
  type CapabilityCommand,
  type FrameBarAction,
  type FramePort,
  type LightDraft,
  type PageParams,
  type ToFrame,
} from "@meetsanctum/ui-sdk";

// The shell's end of an app's page in its frame. It waits for the hello of
// that frame's window, and only that one, with the one-time code the shell
// put in the frame's address, and answers it with one end of a message
// channel. From then on everything goes over that port. The frame's code is
// the app's, so nothing it sends is believed until checked: it asks only
// for AppClient's operations by name, each run through the shell's client
// for that app, which limits it to what the app may do, and at most so many
// at once. A capture of a remote's presses runs in the shell too, and ends
// with the frame. A frame the shell keeps off screen (kept-pages.ts) is
// quiet: no live updates, no captures and no asking the household, until
// it's shown again, when it hears to read afresh what it holds.

/** A draft belongs to the page that opened it, until either one closes. */
export type LightEdit = LightDraft & {
  signal: AbortSignal;
  finish: () => void;
};

/** What the frame tells the shell, once checked. */
export type FrameEvent =
  | { type: "ready" }
  | { type: "failed"; reason: "files" | "stopped" }
  | {
      type: "bar";
      title: string;
      titleLang?: string;
      actions: FrameBarAction[];
      revision: number;
    }
  | { type: "open"; page: string; params: PageParams }
  | { type: "back" }
  | { type: "openSettings" }
  | { type: "openHousehold" }
  | { type: "openAiModels" }
  | { type: "openDevice"; device: string; edit?: LightEdit }
  | { type: "addDevices"; returnParams?: PageParams }
  | { type: "size"; height: number }
  | { type: "key"; key: "Escape" };

export type FrameBridge = {
  send(message: ToFrame): void;
  /** Its live updates and captures, held to the app's current state and grants. */
  renew(): void;
  /** Off screen or on it again. */
  setShown(isShown: boolean): void;
  close(): void;
};

// Requests a frame may have waiting at once; more are refused, not queued.
export const requestsAllowed = 32;
// Captures a frame may hold at once; another ends as it begins.
export const capturesAllowed = 4;
// The tallest a page says it is that's believed, in pixels.
export const tallest = 20_000;
// A bar title or page name longer than this isn't one.
const longestText = 200;
const releaseRetryMs = 5_000;

type Capture = {
  handle: { stop(): Promise<void> };
  stopping?: Promise<void>;
  retrying?: boolean;
};

export function openBridge(options: {
  /** The frame's window, which alone may say hello. */
  frame: () => Window | null;
  code: string;
  client: () => AppClient;
  /** What the frame is told first, once it has its port. */
  setup: () => Extract<ToFrame, { type: "setup" }>;
  /** Changes when the shell shows another page in the same frame. */
  pageRevision?: () => number;
  on: (event: FrameEvent) => void;
  /** Where the shell listens for the hello, the window it shows the frame in. */
  host?: Window;
}): FrameBridge {
  const {
    frame,
    code,
    client,
    setup,
    pageRevision,
    on,
    host = window,
  } = options;
  let port: MessagePort | undefined;
  let unsubscribe: (() => void) | undefined;
  // Whether the page wants live updates, which it gets only while shown.
  let wantsLive = false;
  let isHidden = false;
  // The page's captures by its number for each: stopped ones stay until
  // their release succeeds, so a failed one can be tried again.
  const captures = new Map<number, Capture>();
  let waiting = 0;
  let isAsking = false;
  let isClosed = false;

  let editing: LightEdit | undefined;
  const send = (message: ToFrame) => {
    if (message.type === "show") editing?.finish();
    port?.postMessage(message);
  };

  const hello = (event: MessageEvent) => {
    const from = frame();
    if (!from || event.source !== from || !isFrameHello(event.data)) return;
    if (event.data.code !== code) return;
    host.removeEventListener("message", hello);
    if (event.data.bridge !== frameBridge) {
      return on({ type: "failed", reason: "files" });
    }
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (message) => receive(message.data);
    const answer: FramePort = { sanctum: "port", bridge: frameBridge };
    // A sandboxed frame's origin is opaque, so it can't be named; the
    // message goes to that window alone.
    from.postMessage(answer, "*", [channel.port2]);
    send(setup());
  };
  host.addEventListener("message", hello);

  function receive(data: unknown) {
    if (isClosed || typeof data !== "object" || data === null) return;
    const message = data as Partial<Record<string, unknown>> & {
      type?: unknown;
    };
    switch (message.type) {
      case "request":
        return request(message);
      case "subscribe":
        return live(message.on === true);
      case "capture":
        return capture(message.capture, message.device);
      case "bar": {
        const { title, titleLang, revision } = message;
        const actions = barActionsOf(message.actions);
        if (isText(title) && actions && isRevision(revision)) {
          on({
            type: "bar",
            title,
            ...(isText(titleLang) ? { titleLang } : {}),
            actions,
            revision,
          });
        }
        return;
      }
      case "open":
        if (isText(message.page) && isParams(message.params)) {
          on({ type: "open", page: message.page, params: message.params });
        }
        return;
      case "back":
      case "openSettings":
      case "openHousehold":
      case "openAiModels":
      case "ready":
        return on({ type: message.type });
      case "addDevices":
        if (message.returnParams === undefined)
          return on({ type: "addDevices" });
        if (isParams(message.returnParams)) {
          on({ type: "addDevices", returnParams: message.returnParams });
        }
        return;
      case "openDevice":
        return void openDevice(message.device);
      case "editLight": {
        const { id, capability } = message;
        if (!isCount(id)) return;
        const end = () => send({ type: "lightEdit", id, command: null });
        if (editing || isHidden || !isText(capability)) return end();
        const state = light.state.safeParse(message.state);
        if (!state.success) return end();
        const controller = new AbortController();
        const revision = pageRevision?.();
        editing = {
          capability,
          state: state.data,
          signal: controller.signal,
          onCommand(command) {
            if (!controller.signal.aborted && revision === pageRevision?.()) {
              send({ type: "lightEdit", id, command });
            }
          },
          finish() {
            if (controller.signal.aborted) return;
            editing = undefined;
            controller.abort();
            end();
          },
        };
        return void openDevice(message.device, editing);
      }
      case "size": {
        const { height } = message;
        if (
          typeof height === "number" &&
          Number.isInteger(height) &&
          height >= 0 &&
          height <= tallest
        ) {
          on({ type: "size", height });
        }
        return;
      }
      case "key":
        if (message.key === "Escape") on({ type: "key", key: "Escape" });
        return;
      case "failed":
        editing?.finish();
        return on({
          type: "failed",
          reason: message.reason === "stopped" ? "stopped" : "files",
        });
    }
  }

  // A device the app may read, as its own client lists them: any other id
  // opens nothing.
  async function openDevice(device: unknown, edit?: LightEdit) {
    if (isHidden || !isText(device) || waiting >= requestsAllowed)
      return edit?.finish();
    const revision = pageRevision?.();
    waiting++;
    try {
      const readable = (await client().devices()).find(
        ({ id }) => id === device,
      );
      if (
        isClosed ||
        isHidden ||
        revision !== pageRevision?.() ||
        !readable ||
        (edit &&
          (edit.signal.aborted ||
            !readable.capabilities.some(
              (part) => part.id === edit.capability && part.kind === "light",
            )))
      )
        return edit?.finish();
      on({ type: "openDevice", device, ...(edit && { edit }) });
    } catch {
      // A page that can't read devices opens none.
      edit?.finish();
    } finally {
      waiting--;
    }
  }

  function request(message: Partial<Record<string, unknown>>) {
    const { id } = message;
    if (typeof id !== "number" || !Number.isInteger(id)) return;
    const operation =
      message.op === "release"
        ? releaseOf(message.capture)
        : operationOf(client(), message);
    if (!operation) {
      return send(refusal(id, "That isn't something a page can ask for"));
    }
    if (waiting >= requestsAllowed) {
      return send(refusal(id, "Too much asked at once", "busy"));
    }
    // The household is asked one thing at a time.
    const isAsk = message.op === "ask";
    if (isAsk && isHidden) {
      return send(refusal(id, "The page isn't shown", "busy"));
    }
    if (isAsk && isAsking) {
      return send(refusal(id, "Already asking", "busy"));
    }
    waiting++;
    if (isAsk) isAsking = true;
    const done = () => {
      waiting--;
      if (isAsk) isAsking = false;
    };
    operation().then(
      (value) => {
        done();
        if (!isClosed) send({ type: "answer", id, ok: true, value });
      },
      (error: unknown) => {
        done();
        if (isClosed) return;
        const { message: said = String(error), code } = (error ?? {}) as {
          message?: string;
          code?: unknown;
        };
        send(refusal(id, said, typeof code === "string" ? code : undefined));
      },
    );
  }

  function capture(id: unknown, device: unknown) {
    if (!isCount(id) || captures.has(id)) return;
    let handle: { stop(): Promise<void> } | undefined;
    const ended = (reason: "expired" | "failed") => {
      if (isClosed || captures.get(id)?.handle !== handle) return;
      endCapture(id, reason);
    };
    // One the page can't have ends at once, as one that couldn't start.
    // Those the shell is still releasing for a page it hid don't count.
    const held = [...captures.values()].filter((each) => !each.retrying);
    if (!isText(device) || held.length >= capturesAllowed || isHidden) {
      return send({ type: "captureEnded", capture: id, reason: "failed" });
    }
    try {
      handle = client().capturePresses(device, {
        press: (press) => {
          if (!isClosed && !isHidden && captures.get(id)?.handle === handle) {
            send({ type: "captured", capture: id, press });
          }
        },
        ended,
      });
    } catch {
      return send({ type: "captureEnded", capture: id, reason: "failed" });
    }
    captures.set(id, { handle });
  }

  function endCapture(id: number, reason: "expired" | "failed") {
    send({ type: "captureEnded", capture: id, reason });
    // An end can precede a successful release. Keep its handle until
    // cleanup succeeds, so the page can retry a failed release.
    void releaseOf(id)!().catch(() => undefined);
  }

  // Ends one of the page's captures, which may have ended already.
  function releaseOf(id: unknown): (() => Promise<unknown>) | undefined {
    if (!isCount(id)) return undefined;
    return async () => {
      const capture = captures.get(id);
      if (capture) await releaseCapture(id, capture);
    };
  }

  function releaseCapture(id: number, capture: Capture) {
    return (capture.stopping ??= capture.handle
      .stop()
      .then(() => {
        captures.delete(id);
      })
      .finally(() => {
        capture.stopping = undefined;
      }));
  }

  // The shell owns cleanup when the page goes away, even if it comes back
  // or the frame closes while a retry is pending.
  function retryRelease(id: number, capture: Capture) {
    if (capture.retrying) return;
    capture.retrying = true;
    const until = performance.now() + pressCaptureDurationMs;
    const stop = () => {
      if (captures.get(id) !== capture) return;
      void releaseCapture(id, capture).catch(() => {
        if (performance.now() < until) setTimeout(stop, releaseRetryMs);
        else captures.delete(id);
      });
    };
    stop();
  }

  function live(on: boolean) {
    wantsLive = on;
    if (on && !unsubscribe && !isHidden) {
      unsubscribe = client().subscribe({
        message: (message) => send({ type: "live", message }),
        refresh: () => send({ type: "refresh" }),
      });
    } else if (!on && unsubscribe) {
      unsubscribe();
      unsubscribe = undefined;
    }
  }

  return {
    send,
    renew() {
      const app = client().app;
      if (
        editing &&
        (app.state !== "running" ||
          !deviceKindsOf(app.permissions).reads.has("light"))
      ) {
        editing.finish();
      }
      if (
        app.state !== "running" ||
        !deviceKindsOf(app.permissions).reads.has("button")
      ) {
        for (const id of captures.keys()) endCapture(id, "failed");
      }
      if (!unsubscribe) return;
      live(false);
      live(true);
    },
    setShown(isShown) {
      if (isClosed || isHidden === !isShown) return;
      isHidden = !isShown;
      if (isHidden) {
        editing?.finish();
        // What the page held back reaches workflows again.
        for (const [id, capture] of captures) {
          if (!capture.retrying) {
            send({ type: "captureEnded", capture: id, reason: "expired" });
            retryRelease(id, capture);
          }
        }
        unsubscribe?.();
        unsubscribe = undefined;
        return;
      }
      if (wantsLive) live(true);
      send({ type: "refresh" });
    },
    close() {
      isClosed = true;
      editing?.finish();
      host.removeEventListener("message", hello);
      // What the page held back reaches workflows again.
      for (const [id, capture] of captures) retryRelease(id, capture);
      unsubscribe?.();
      unsubscribe = undefined;
      port?.close();
    },
  };
}

// The operation a request names, run through the app's client, or none for
// what isn't one.
function operationOf(
  client: AppClient,
  message: Partial<Record<string, unknown>>,
): (() => Promise<unknown>) | undefined {
  switch (message.op) {
    case "call": {
      const { actionId, input } = message;
      return isText(actionId) ? () => client.call(actionId, input) : undefined;
    }
    case "places":
      return () => client.places();
    case "devices":
      return () => client.devices();
    case "command":
      // The core checks the command itself, and what the app may command.
      return typeof message.command === "object" && message.command !== null
        ? () => client.command(message.command as CapabilityCommand)
        : undefined;
    case "entities":
      return () => client.entities();
    case "settings":
      return () => client.settings();
    case "hearing":
      return () => client.hearing();
    case "ask": {
      const { permissions } = message;
      return Array.isArray(permissions) &&
        permissions.length > 0 &&
        permissions.every(isText)
        ? () => client.ask(permissions)
        : undefined;
    }
  }
  return undefined;
}

const refusal = (
  id: number,
  message: string,
  code?: string,
): Extract<ToFrame, { type: "answer" }> => ({
  type: "answer",
  id,
  ok: false,
  error: code ? { message, code } : { message },
});

// The top bar's actions as a page describes them: at most three, the
// primary one at most, each a word to draw; anything else is none.
function barActionsOf(value: unknown): FrameBarAction[] | undefined {
  if (!Array.isArray(value) || value.length > 3) return undefined;
  const actions: FrameBarAction[] = [];
  for (const each of value as Partial<Record<string, unknown>>[]) {
    if (typeof each !== "object" || each === null) return undefined;
    const { id, label, primary, disabled } = each;
    if (!isText(id) || !isText(label) || label.length > 40) return undefined;
    actions.push({
      id,
      label,
      ...(primary === true ? { primary: true } : {}),
      ...(disabled === true ? { disabled: true } : {}),
    });
  }
  const ids = new Set(actions.map((action) => action.id));
  const primaries = actions.filter((action) => action.primary).length;
  return ids.size === actions.length && primaries <= 1 ? actions : undefined;
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const isRevision = isCount;

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= longestText;

function isParams(value: unknown): value is PageParams {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (each) => typeof each === "string" && each.length <= longestText,
    )
  );
}
