// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startCoreStatusPolling, type CoreStatus } from "../src/core-status";

const healthy = { service: "core", status: "ok", version: "test" };

beforeEach(() => {
  vi.stubEnv("VITE_SANCTUM_CORE_URL", "http://core.test:4100");
});

function hangUntilAborted(signal: AbortSignal) {
  return new Promise<Response>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("startCoreStatusPolling", () => {
  it("asks the configured core, not the page's origin", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(healthy));
    const statuses: CoreStatus[] = [];
    const { stop } = startCoreStatusPolling((status) => statuses.push(status));

    await vi.waitFor(() =>
      expect(statuses).toEqual([{ state: "online", version: "test" }]),
    );
    expect(fetch.mock.calls[0]?.[0]).toBe("http://core.test:4100/api/health");
    stop();
  });

  it("times out, recovers, and cancels on cleanup", async () => {
    vi.useFakeTimers();
    const statuses: CoreStatus[] = [];
    const signals: AbortSignal[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, options) => {
      const signal = options?.signal as AbortSignal;
      signals.push(signal);
      return signals.length === 2
        ? Promise.resolve(Response.json(healthy))
        : hangUntilAborted(signal);
    });

    const { stop } = startCoreStatusPolling((status) => statuses.push(status));
    expect(signals).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(signals[0]?.aborted).toBe(true);
    expect(statuses).toEqual([{ state: "offline" }]);

    // A core that is away is asked again soon.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(statuses.at(-1)).toEqual({ state: "online", version: "test" });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(signals).toHaveLength(3);

    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(signals[2]?.aborted).toBe(true);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(signals).toHaveLength(3);
    expect(statuses).toHaveLength(2);
  });

  it("keeps isolated misses out of the reported status", async () => {
    vi.useFakeTimers();
    const answers = [true, false, true, false];
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        answers.shift()
          ? Promise.resolve(Response.json(healthy))
          : Promise.reject(new TypeError("Failed to fetch")),
      );
    const statuses: CoreStatus[] = [];
    const onFirstMiss = vi.fn();
    const { stop } = startCoreStatusPolling(
      (status) => statuses.push(status),
      onFirstMiss,
    );
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onFirstMiss).toHaveBeenCalledTimes(1);
    // The next check comes soon, so the miss is not held long.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetch).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(onFirstMiss).toHaveBeenCalledTimes(2);
    expect(statuses).toEqual([
      { state: "online", version: "test" },
      { state: "online", version: "test" },
    ]);
    stop();
  });

  it("says a core that was answering is away once it misses two checks in a row", async () => {
    vi.useFakeTimers();
    const answers = [true, false, false, false, true, false];
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        answers.shift()
          ? Promise.resolve(Response.json(healthy))
          : Promise.reject(new TypeError("Failed to fetch")),
      );
    const statuses: CoreStatus[] = [];
    const { stop, checkNow } = startCoreStatusPolling((status) =>
      statuses.push(status),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);

    // Being told to ask again does not cut the wait for the second check short.
    checkNow();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(statuses).toEqual([{ state: "online", version: "test" }]);

    await vi.advanceTimersByTimeAsync(1);
    expect(statuses.at(-1)).toEqual({ state: "offline" });

    // Once away, every miss says so, and the next answer brings it back.
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(statuses.slice(1)).toEqual([
      { state: "offline" },
      { state: "offline" },
      { state: "online", version: "test" },
    ]);

    // Back and answering, it may miss one again unseen.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(statuses).toHaveLength(4);
    stop();
  });

  it("never overlaps a slow response with the next poll", async () => {
    vi.useFakeTimers();
    let resolveResponse!: (response: Response) => void;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        }),
    );

    const { stop } = startCoreStatusPolling(() => {});
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetch).toHaveBeenCalledTimes(1);

    resolveResponse(Response.json(healthy));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetch).toHaveBeenCalledTimes(1);

    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("says a core waiting for its update to commit is updating", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ ...healthy, version: "dev-2", updatePending: true }),
    );
    const statuses: CoreStatus[] = [];
    const { stop } = startCoreStatusPolling((status) => statuses.push(status));

    await vi.waitFor(() =>
      expect(statuses).toEqual([{ state: "updating", version: "dev-2" }]),
    );
    stop();
  });

  it("asks again at once when told, but never twice at the same time", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(healthy));
    const { stop, checkNow } = startCoreStatusPolling(() => {});
    checkNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    checkNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);

    // The next regular check counts from the last one.
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    stop();
  });

  it("cancels a scheduled check when hidden and asks once when shown", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(healthy));
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const { stop } = startCoreStatusPolling(() => {});
    await vi.advanceTimersByTimeAsync(0);

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetch).toHaveBeenCalledTimes(2);
    stop();
  });

  it("waits for the rest of the retry delay when shown after a miss", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("Failed to fetch"))
      .mockImplementationOnce(async () => Response.json(healthy));
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const statuses: CoreStatus[] = [];
    const { stop } = startCoreStatusPolling((status) => statuses.push(status));
    await vi.advanceTimersByTimeAsync(10_100);
    expect(fetch).toHaveBeenCalledTimes(2);

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(100);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));

    await vi.advanceTimersByTimeAsync(1_799);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(statuses).toEqual([{ state: "online", version: "test" }]);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(statuses.at(-1)).toEqual({ state: "offline" });
    stop();
  });

  it.each([
    null,
    { service: "manager", status: "ok", version: "test" },
    { service: "core", status: "error", version: "test" },
    { service: "core", status: "ok", version: {} },
  ])("treats an invalid health response as offline: %j", async (body) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json(body),
    );
    const statuses: CoreStatus[] = [];
    const { stop } = startCoreStatusPolling((status) => statuses.push(status));

    await vi.waitFor(() => expect(statuses).toEqual([{ state: "offline" }]));
    stop();
  });
});
