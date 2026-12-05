import type {
  CapabilityInfo,
  DeviceInfo,
  ModelSourceInfo,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { examplesOf } from "../src/assistant/examples";
import {
  conversationSource,
  staysLocalBefore,
} from "../src/assistant/model-line";
import {
  dayBefore,
  groupThreads,
  turnsOf,
  type ListedThread,
  type ReadThread,
} from "../src/assistant/threads";
import { heard, sent, taken, type Turn } from "../src/assistant/turns";
import { device, light, places } from "./device-tiles-fixtures";

// The parts of the chat's frame that need no screen: Conversations' groups
// and a reopened thread's turns, the examples a home's rooms and devices
// give, and the model a conversation asks.

function thread(id: string, lastAt: string): ListedThread {
  return {
    id,
    title: id,
    from: "client",
    startedAt: lastAt,
    lastAt,
    archived: false,
    source: null,
    running: false,
  };
}

describe("Conversations", () => {
  it("groups threads under Today, Yesterday and Earlier by the home's days", () => {
    const threads = [
      thread("now", "2026-12-05T09:00:00Z"),
      thread("last night", "2026-12-04T23:30:00Z"),
      thread("yesterday", "2026-12-04T08:00:00Z"),
      thread("last week", "2026-11-28T08:00:00Z"),
    ];
    // The home is an hour ahead of UTC.
    const dateOf = (at: number) =>
      new Date(at + 60 * 60_000).toISOString().slice(0, 10);

    expect(
      groupThreads(threads, dateOf, "2026-12-05").map(({ group, threads }) => [
        group,
        threads.map((each) => each.id),
      ]),
    ).toEqual([
      ["today", ["now", "last night"]],
      ["yesterday", ["yesterday"]],
      ["earlier", ["last week"]],
    ]);
    expect(groupThreads([], dateOf, "2026-12-05")).toEqual([]);
  });

  it("knows the day before across months and years", () => {
    expect(dayBefore("2026-12-01")).toBe("2026-11-30");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });

  it("reopens a thread as turns, its last still running while it runs", () => {
    const read: ReadThread = {
      thread: { ...thread("t", "2026-12-05T09:00:00Z"), running: true },
      request: "original",
      exchanges: [
        {
          id: 1,
          asked: "Turn off the Office lights",
          at: "2026-12-05T08:59:00Z",
          how: "typed",
          from: "Kitchen Tablet",
          answeredIn: "local",
          model: "Qwen3 8B",
          reply: { text: "Done." },
          cutOff: false,
        },
        {
          id: 2,
          asked: "And the hall",
          at: "2026-12-05T09:00:00Z",
          how: "typed",
          from: "Kitchen Tablet",
          answeredIn: "cloud",
          model: null,
          reply: null,
          cutOff: false,
        },
      ],
      before: null,
    };

    const state = turnsOf(read, 7);

    expect(state.thread).toBe("t");
    expect(state.next).toBe(7);
    expect(state.turns).toEqual([
      {
        key: -1,
        text: "Turn off the Office lights",
        at: Date.parse("2026-12-05T08:59:00Z"),
        place: "local",
        model: "Qwen3 8B",
        reply: { text: "Done." },
        ended: "done",
      },
      {
        key: -2,
        request: "original",
        text: "And the hall",
        at: Date.parse("2026-12-05T09:00:00Z"),
        place: "cloud",
      },
    ]);
    const foreign = heard(state, "other", "foreign", {
      kind: "reply",
      reply: { text: "Elsewhere" },
    });
    expect(foreign).toBe(state);
    const replying = heard(state, "t", "original", {
      kind: "reply",
      reply: { text: "The hall is off." },
    });
    const ended = heard(replying, "t", "original", {
      kind: "ended",
      why: "done",
    });
    expect(ended.turns[1]).toMatchObject({
      request: "original",
      reply: { text: "The hall is off." },
      ended: "done",
    });

    // A correction can announce itself before its acceptance and the old end.
    let corrected = sent(state, "The landing", Date.now());
    corrected = heard(corrected, "t", "correction", {
      kind: "taken",
      text: "The landing",
      how: "typed",
      from: { kind: "client", name: "Kitchen Tablet" },
      at: "2026-12-05T09:00:01Z",
    });
    corrected = heard(corrected, "t", "original", {
      kind: "ended",
      why: "taken_over",
    });
    corrected = heard(corrected, "t", "correction", {
      kind: "reply",
      reply: { text: "The landing is off." },
    });
    corrected = taken(corrected, 7, "correction", "t");
    expect(corrected.turns[1]).toMatchObject({
      request: "original",
      ended: "taken_over",
    });
    expect(corrected.turns[1]!.reply).toBeUndefined();
    expect(corrected.turns[2]).toMatchObject({
      request: "correction",
      reply: { text: "The landing is off." },
    });

    // Once it no longer runs, the last ended without a reply.
    expect(
      turnsOf({ ...read, thread: { ...read.thread, running: false } }, 7)
        .turns[1]!.ended,
    ).toBe("done");
  });
});

function contact(id: string, name: string, type: DeviceInfo["type"]) {
  const capability = {
    ...light(null),
    id: "contact",
    kind: "contact",
    features: {},
  } as unknown as CapabilityInfo;
  return { ...device(id, name, "kitchen", [capability]), type };
}

describe("a new conversation's examples", () => {
  it("names the home's lit rooms in its order, and a door before a sensor", () => {
    const devices = [
      device("lamp", "Lamp", "kitchen", [light({ on: true })]),
      device("ceiling", "Ceiling", "living", [light({ on: false })]),
      contact("sensor", "Fridge Sensor", "contact"),
      contact("door", "Front Door", "door"),
    ];
    expect(examplesOf(devices, places)).toEqual([
      { kind: "lightsOff", name: "Living room" },
      { kind: "cosy", name: "Kitchen" },
      { kind: "shut", name: "Front Door" },
    ]);
  });

  it("shows fewer where the home has less", () => {
    const lamp = device("lamp", "Lamp", "kitchen", [light({ on: true })]);
    expect(examplesOf([lamp], places)).toEqual([
      { kind: "lightsOff", name: "Kitchen" },
      { kind: "cosy", name: "Kitchen" },
    ]);
    expect(examplesOf([], places)).toEqual([]);
    expect(examplesOf([lamp], undefined)).toEqual([]);
  });
});

describe("a conversation's model", () => {
  const home = { id: "home", inUse: true } as ModelSourceInfo;
  const other = { id: "other", inUse: false } as ModelSourceInfo;

  it("is the one it chose while the home has it, else the home's", () => {
    expect(conversationSource([home, other], "other")).toBe(other);
    expect(conversationSource([home, other], undefined)).toBe(home);
    expect(conversationSource([home], "other")).toBe(home);
    expect(conversationSource(undefined, "other")).toBeUndefined();
  });

  it("says earlier messages stay local where it went from Local to Cloud", () => {
    const turns = [
      { key: 1, text: "a", at: 0, place: "local" },
      { key: 2, text: "b", at: 0, place: "cloud" },
      { key: 3, text: "c", at: 0, place: "cloud" },
    ] satisfies Turn[];
    expect(
      [0, 1, 2].map((index) => staysLocalBefore(turns, index, "cloud")),
    ).toEqual([false, true, false]);
    // The line goes at the end once the next request would go to Cloud.
    expect(staysLocalBefore(turns.slice(0, 1), 1, "cloud")).toBe(true);
    expect(staysLocalBefore(turns.slice(0, 1), 1, "local")).toBe(false);
  });
});
