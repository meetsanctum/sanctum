import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createUpdateTurns,
  type TurnAnswer,
} from "../src/app-host/update-turns.js";

// The line apps' updates wait in for the manager's one slot: who asks first,
// and that only the first in line asks at all.

type Item = { rank: number };

function line(answers: (key: string) => TurnAnswer) {
  const asked: string[] = [];
  const turns = createUpdateTurns<Item>({
    settleMs: 100,
    pauseMs: 1_000,
    rank: (item) => item.rank,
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

  it("asks nothing once closed", async () => {
    const { turns, asked } = line(() => "began");
    turns.join("sanctum.zigbee", { rank: 1 });
    turns.close();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked).toEqual([]);
  });
});
