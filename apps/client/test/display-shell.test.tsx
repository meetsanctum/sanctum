// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { setCredential } from "../src/core-fetch";
import { setCoreBaseUrl } from "../src/core-url";
import { connectLive } from "../src/live";
import { noteCoreVersion } from "../src/served-version";
import { getShell } from "../src/shell";
import { host } from "./home-shell-fixtures";

// The shell a core serves on its display port, over plain HTTP, in a wall
// display's web view: a plain browser, with no shell around the page.

const status = {
  hostId: "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73",
  homeId: "0d5c1f0a-7a43-4b6e-8f0e-2f6a0c9b1e55",
  claimed: true,
};

let root: Root;
let container: HTMLDivElement;
let requested: string[];

function answer(display: boolean) {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      requested.push(path);
      if (path === "/api/auth/status") {
        return Response.json({ ...status, ...(display && { display: true }) });
      }
      // The pairing request stays open: the screen is what's checked.
      return new Promise<Response>(() => {});
    }),
  );
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function show() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<App />));
  await wait(0);
  await wait(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
    },
  );
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  setCredential(null);
  setCoreBaseUrl(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a wall display", () => {
  it("goes straight to its code, with no way back to choose or sign in", async () => {
    answer(true);
    await show();
    expect(container.querySelector("h1")?.textContent).toBe(
      "Add this device to Sanctum",
    );
    expect(requested).toContain("/api/auth/pair/request");
    const labels = [...container.querySelectorAll("button")].map(
      (button) => button.textContent ?? button.getAttribute("aria-label"),
    );
    expect(labels.join(" ")).not.toMatch(/Back/);
  });

  it("leaves a browser on the core's own address to choose as before", async () => {
    answer(false);
    await show();
    expect(container.querySelector("h1")?.textContent).toBe("Choose your home");
    expect(requested).not.toContain("/api/auth/pair/request");
  });
});

describe("a shell the core served", () => {
  beforeEach(() => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_SANCTUM_VERSION", "0.4.0");
  });

  it("loads again once the core's version changes, and not before", () => {
    const reload = vi.fn();
    noteCoreVersion("0.4.0", reload);
    noteCoreVersion("0.4.0", reload);
    expect(reload).not.toHaveBeenCalled();
    noteCoreVersion("0.5.0", reload);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("loads again if the core updated before pairing finished", () => {
    const reload = vi.fn();
    noteCoreVersion("0.5.0", reload);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("keeps the page usable if a reload brings back the same build", async () => {
    const reload = vi.fn();
    noteCoreVersion("0.5.0", reload);
    expect(reload).toHaveBeenCalledOnce();

    // A fresh module starts with no memory except the window's session.
    vi.resetModules();
    const { noteCoreVersion: afterReload } =
      await import("../src/served-version");
    afterReload("0.5.0", reload);
    afterReload("0.5.0", reload);
    expect(reload).toHaveBeenCalledOnce();

    afterReload("0.6.0", reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it.each(["getItem", "setItem"])(
    "keeps the page loaded if session storage's %s fails",
    (method) => {
      vi.stubGlobal("sessionStorage", {
        getItem: () => null,
        setItem: () => undefined,
        [method]: () => {
          throw new DOMException("denied", "SecurityError");
        },
      });
      const reload = vi.fn();
      expect(() => noteCoreVersion("0.5.0", reload)).not.toThrow();
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it("checks versions on live reconnects and loads again only after an update", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...location, reload });
    let receive!: (version: string) => void;
    let disconnect!: () => void;
    const opened = vi.fn();
    vi.stubGlobal(
      "WebSocket",
      class {
        onmessage?: (event: MessageEvent) => void;
        onclose?: (event: CloseEvent) => void;
        constructor() {
          opened();
          receive = (version) =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: JSON.stringify({ type: "ready", version }),
              }),
            );
          disconnect = () => this.onclose?.(new CloseEvent("close"));
        }
        close() {}
      },
    );
    setCredential(host);
    setCoreBaseUrl(host.url);
    const onState = vi.fn();
    const live = connectLive(onState);
    try {
      receive("0.4.0");
      expect(onState).toHaveBeenLastCalledWith("live");
      expect(reload).not.toHaveBeenCalled();

      disconnect();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened).toHaveBeenCalledTimes(2);
      receive("0.4.0");
      expect(reload).not.toHaveBeenCalled();

      disconnect();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(opened).toHaveBeenCalledTimes(3);
      receive("0.5.0");
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      live.stop();
    }
  });

  it("stays put where it came with its own build, as in development", () => {
    vi.stubEnv("DEV", true);
    const reload = vi.fn();
    noteCoreVersion("0.4.0", reload);
    noteCoreVersion("0.5.0", reload);
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves a desktop app's own build loaded", () => {
    const shell = getShell();
    vi.stubGlobal("sanctumShell", { ...shell, platform: "macos" });
    const reload = vi.fn();
    noteCoreVersion("0.5.0", reload);
    expect(reload).not.toHaveBeenCalled();
  });
});
