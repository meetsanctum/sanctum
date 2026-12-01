// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";

import { App } from "../src/App";
import type { Shell, StoredHost } from "../src/shell";
import { deferred } from "./deferred";

it("reports the first screen drawn on its second frame", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const stored = deferred<StoredHost | null>();
  const drawn = vi.fn(async () => {});
  vi.stubGlobal("sanctumShell", {
    platform: "macos",
    deviceName: async () => "Mac",
    discovery: { watch: () => () => {} },
    credentials: {
      isSecure: async () => true,
      load: () => stored.promise,
      save: async () => {},
      forget: async () => {},
    },
    trust: null,
    preferences: { get: async () => null, set: async () => {} },
    window: {
      setControls: async () => {},
      setSidebar: async () => {},
      onToggleSidebar: () => () => {},
      drawn,
    },
  } satisfies Shell);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const nextFrame = () => {
    act(() => {
      vi.advanceTimersToNextFrame();
    });
  };

  await act(async () => root.render(<App />));
  expect(container.querySelector("h1")).toBeNull();
  nextFrame();
  nextFrame();
  expect(drawn).not.toHaveBeenCalled();

  await act(async () => stored.resolve(null));
  expect(container.querySelector("h1")?.textContent).toBe("Choose your home");
  expect(drawn).not.toHaveBeenCalled();
  nextFrame();
  expect(drawn).not.toHaveBeenCalled();
  nextFrame();
  expect(drawn).toHaveBeenCalledTimes(1);
  nextFrame();
  expect(drawn).toHaveBeenCalledTimes(1);
});
