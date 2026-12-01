import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createUpdateTurns,
  type TurnAnswer,
} from "../src/app-host/update-turns.js";
import { deferredResult } from "./support.js";

// The line apps' updates wait in for the manager's one slot: who asks first,
// and that only the first in line asks at all.

type Item = { rank: number };

function line(answers: (key: string) => TurnAnswer) {
  const asked: string[] = [];
  const turns = createUpdateTurns<Item>({
    settleMs: 100,
    pauseMs: 1_000,
    rank: (item) => item.rank,
    same: (a, b) => a === b,
    onError: vi.fn(),
    ask: async (key) => {
      asked.push(key);
      return answers(key);
    },
  });
  return { turns, asked };
}

describe("apps' update turns", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sorts those arriving together, devices' apps first, then by arrival", async () => {
    const { turns, asked } = line(() => "began");
    turns.join("sanctum.weather", { rank: 2 });
    turns.join("sanctum.moods", { rank: 2 });
    turns.join("sanctum.zigbee", { rank: 1 });
    turns.join("sanctum.esphome", { rank: 1 });
    await vi.advanceTimersByTimeAsync(99);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked).toEqual([
      "sanctum.zigbee",
      "sanctum.esphome",
      "sanctum.weather",
      "sanctum.moods",
    ]);
  });

  it("lets only the first in line ask while the slot is taken", async () => {
    let isTaken = true;
    const { turns, asked } = line(() => (isTaken ? "waits" : "began"));
    turns.join("sanctum.moods", { rank: 2 });
    turns.join("sanctum.zigbee", { rank: 1 });
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(asked).toEqual([
      "sanctum.zigbee",
      "sanctum.zigbee",
      "sanctum.zigbee",
      "sanctum.zigbee",
    ]);

    isTaken = false;
    turns.freed();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.slice(4)).toEqual(["sanctum.zigbee", "sanctum.moods"]);
  });

  it("asks at once when the slot is freed, not at the next try", async () => {
    let isTaken = true;
    const { turns, asked } = line(() => (isTaken ? "waits" : "began"));
    turns.join("sanctum.zigbee", { rank: 1 });
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toHaveLength(1);
    isTaken = false;
    turns.freed();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(["sanctum.zigbee", "sanctum.zigbee"]);
  });

  it("moves on from one that left, and lets a newer arrival ask in its place", async () => {
    const answers: Record<string, TurnAnswer> = {
      "sanctum.zigbee": "left",
      "sanctum.moods": "waits",
    };
    const { turns, asked } = line((key) => answers[key] ?? "began");
    turns.join("sanctum.zigbee", { rank: 1 });
    turns.join("sanctum.moods", { rank: 2 });
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toEqual(["sanctum.zigbee", "sanctum.moods"]);

    answers["sanctum.moods"] = "began";
    turns.join("sanctum.moods", { rank: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(["sanctum.zigbee", "sanctum.moods", "sanctum.moods"]);
    expect(turns.asking()).toBeUndefined();
  });

  it("uses a slot release during a request only after that request settles", async () => {
    const first = deferredResult<TurnAnswer>();
    const ask = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue("began");
    const turns = createUpdateTurns<Item>({
      settleMs: 0,
      pauseMs: 1_000,
      rank: (item) => item.rank,
      same: (a, b) => a === b,
      onError: vi.fn(),
      ask,
    });
    const item = { rank: 1 };
    turns.join("sanctum.example", item);
    turns.freed();
    await vi.advanceTimersByTimeAsync(100);
    expect(ask).toHaveBeenCalledExactlyOnceWith("sanctum.example", item);

    first.resolve("waits");
    await vi.advanceTimersByTimeAsync(1);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(turns.asking()).toBeUndefined();
  });

  it("lets other apps ask while a failed update waits before retrying", async () => {
    let attempts = 0;
    const { turns, asked } = line((id) =>
      id === "sanctum.zigbee" && ++attempts === 1 ? "defer" : "began",
    );
    turns.join("sanctum.zigbee", { rank: 1 });
    turns.join("sanctum.moods", { rank: 2 });
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toEqual(["sanctum.zigbee", "sanctum.moods"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked).toEqual([
      "sanctum.zigbee",
      "sanctum.moods",
      "sanctum.zigbee",
    ]);
  });

  it("lets a replacement and the next app ask past a request that never settles", async () => {
    const stuck = deferredResult<TurnAnswer>();
    const ask = vi
      .fn()
      .mockReturnValueOnce(stuck.promise)
      .mockResolvedValue("began");
    const turns = createUpdateTurns<Item>({
      settleMs: 0,
      pauseMs: 1_000,
      rank: (item) => item.rank,
      same: (a, b) => a === b,
      onError: vi.fn(),
      ask,
    });
    const before = { rank: 1 };
    const after = { rank: 1 };
    const next = { rank: 2 };
    turns.join("sanctum.example", before);
    turns.join("sanctum.moods", next);
    turns.join("sanctum.example", after);
    await vi.advanceTimersByTimeAsync(0);
    expect(ask.mock.calls).toEqual([
      ["sanctum.example", before],
      ["sanctum.example", after],
      ["sanctum.moods", next],
    ]);
    expect(ask.mock.calls[1]?.[1]).toBe(after);
    expect(turns.asking()).toBeUndefined();

    stuck.resolve("began");
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("keeps the replacement's retry pause when the old request settles", async () => {
    const old = deferredResult<TurnAnswer>();
    const ask = vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce("waits")
      .mockResolvedValue("began");
    const turns = createUpdateTurns<Item>({
      settleMs: 0,
      pauseMs: 1_000,
      rank: (item) => item.rank,
      same: (a, b) => a === b,
      onError: vi.fn(),
      ask,
    });
    const replacement = { rank: 1 };
    turns.join("sanctum.example", { rank: 1 });
    turns.join("sanctum.example", replacement);
    await vi.advanceTimersByTimeAsync(100);

    old.resolve("left");
    await vi.advanceTimersByTimeAsync(899);
    expect(ask).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(ask).toHaveBeenLastCalledWith("sanctum.example", replacement);
  });

  it("asks nothing once closed", async () => {
    const { turns, asked } = line(() => "began");
    turns.join("sanctum.zigbee", { rank: 1 });
    turns.close();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked).toEqual([]);
  });
});
