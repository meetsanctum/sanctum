// @vitest-environment jsdom
import {
  frameBridge,
  startFrame,
  type FrameContext,
  type FromFrame,
  type ToFrame,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { deferred } from "./deferred";
import { context, info, message } from "./frames-support";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

// Drive the page's runtime directly, to see every message it posts.
async function start() {
  const postMessage = vi.fn<(message: FromFrame) => void>();
  const port = { postMessage, onmessage: null } as unknown as MessagePort;
  vi.spyOn(window, "postMessage").mockImplementation(() => {
    window.dispatchEvent(
      message(
        { sanctum: "port", bridge: frameBridge },
        { source: window, ports: [port] },
      ),
    );
  });
  const send = (data: ToFrame) =>
    port.onmessage!(new MessageEvent("message", { data }));
  await act(async () => {
    startFrame(async () => ({
      default: {
        id: info.id,
        version: info.version,
        pages: {
          main: () => <p>Forecast</p>,
          day: () => <p>Today's forecast</p>,
          models: ({ openAiModels }) => (
            <button onClick={openAiModels}>Choose a model</button>
          ),
        },
      },
    }));
    send({
      type: "setup",
      app: info,
      page: "main",
      params: {},
      context,
    });
  });
  return {
    postMessage,
    setContext: (next: Partial<FrameContext>) =>
      act(async () =>
        send({ type: "context", context: { ...context, ...next } }),
      ),
    showModels: () =>
      act(async () => send({ type: "show", page: "models", params: {} })),
    showDay: () =>
      act(async () => send({ type: "show", page: "day", params: {} })),
    ready: () =>
      postMessage.mock.calls
        .map(([message]) => message)
        .filter(({ type }) => type === "ready"),
  };
}

function controlPaint(ready: () => Promise<void>) {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    get: () => ({ ready: ready() }),
  });
  return () => {
    vi.useRealTimers();
    delete (document as { fonts?: unknown }).fonts;
  };
}

it("sends the AI Models navigation message when the page's button is pressed", async () => {
  const restore = controlPaint(() => Promise.resolve());
  try {
    const { postMessage, showModels } = await start();
    await showModels();
    const button = document.querySelector("button")!;
    expect(button.textContent).toBe("Choose a model");
    await act(async () => button.click());
    expect(postMessage).toHaveBeenCalledWith({ type: "openAiModels" });
  } finally {
    restore();
  }
});

it("marks the page's document in the shell's language", async () => {
  const restore = controlPaint(() => Promise.resolve());
  try {
    const { setContext } = await start();
    expect(document.documentElement.lang).toBe("en");
    await setContext({ language: "de" });
    expect(document.documentElement.lang).toBe("de");
  } finally {
    restore();
  }
});

it("reports readiness once the mounted page has had a chance to paint", async () => {
  const restore = controlPaint(() => Promise.resolve());
  try {
    const { ready } = await start();
    expect(document.body.textContent).toBe("Forecast");
    expect(ready()).toEqual([]);
    vi.advanceTimersToNextFrame();
    await Promise.resolve();
    vi.advanceTimersToNextFrame();
    expect(ready()).toEqual([]);
    vi.advanceTimersToNextFrame();
    expect(ready()).toEqual([{ type: "ready" }]);
    vi.advanceTimersByTime(250);
    expect(ready()).toHaveLength(1);
  } finally {
    restore();
  }
});

it("cancels a page's readiness wait when another page replaces it", async () => {
  const first = deferred<void>();
  const second = deferred<void>();
  let fonts = first.promise;
  const restore = controlPaint(() => fonts);
  try {
    const { ready, showDay } = await start();
    vi.advanceTimersToNextFrame();
    fonts = second.promise;
    await showDay();
    expect(document.body.textContent).toBe("Today's forecast");
    vi.advanceTimersToNextFrame();
    first.resolve();
    await Promise.resolve();
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(ready()).toEqual([]);

    second.resolve();
    await Promise.resolve();
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(ready()).toEqual([{ type: "ready" }]);
  } finally {
    restore();
  }
});
