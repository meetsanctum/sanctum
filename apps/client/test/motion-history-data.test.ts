import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { DeviceHistory } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  daysOf,
  joinedSpans,
  spansOf,
  spanTimes,
  type Day,
} from "../src/device-history-data";
import {
  motionSentence,
  motionSpanText,
  motionWeekHeadline,
  roomSpans,
} from "../src/motion-history-data";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

// A motion sensor's Motion page: its day as spans of motion, quiet and
// nothing known, and its week as motion time a day, from core History.

const minute = 60_000;
const hour = 60 * minute;
// 15:00 where the tests run, so local midnight is as far back in any zone.
const now = new Date(2026, 9, 31, 15, 0).getTime();
const from = now - 24 * hour;

function history(
  states: [number, "online" | "offline", object | null][],
): Pick<DeviceHistory, "kind" | "states"> {
  return {
    kind: "motion",
    states: states.map(([at, availability, state]) => ({
      at: new Date(at).toISOString(),
      availability,
      state: state as Record<string, unknown> | null,
    })),
  };
}

describe("a motion sensor's day", () => {
  const day = spansOf(
    history([
      [from - hour, "online", { motion: false }],
      [from + hour, "online", { motion: true, sensitivity: "medium" }],
      // Its settings changed during the motion.
      [
        from + hour + 10 * minute,
        "online",
        { motion: true, sensitivity: "high" },
      ],
      [from + 2 * hour, "online", { motion: false, sensitivity: "high" }],
      [from + 5 * hour, "offline", { motion: false, sensitivity: "high" }],
      [from + 6 * hour, "online", { motion: false, sensitivity: "high" }],
      [now - 2 * hour - 4 * minute, "online", { motion: true }],
      [now - 2 * hour + 30 * minute, "online", { motion: false }],
    ]),
    from,
    now,
  );

  it("is motion as on, however its settings changed meanwhile", () => {
    const spans = joinedSpans(day);
    expect(
      spans.map((span) => [
        (span.from - from) / minute,
        motionSpanText("en", span),
      ]),
    ).toEqual([
      [0, "Quiet"],
      [60, "Motion"],
      [120, "Quiet"],
      [300, "Offline"],
      [360, "Quiet"],
      [1316, "Motion"],
      [1350, "Quiet"],
    ]);
    expect(spanTimes(clock, spans[1]!, now)).toBe("16:00–17:00");
    expect(spanTimes(clock, spans.at(-1)!, now)).toBe("13:30–now");
  });

  it("says how long there was motion, and when the last ended", () => {
    expect(motionSentence(clock, day, from, now)).toBe(
      "1 h 34 min of motion, the last at 13:30",
    );
  });

  it("says since when while there is motion now", () => {
    const moving = spansOf(
      history([
        [from - hour, "online", { motion: false }],
        [now - 25 * minute, "online", { motion: true }],
        // A settings report must not restart the current motion span.
        [now - 5 * minute, "online", { motion: true, sensitivity: "high" }],
      ]),
      from,
      now,
    );
    expect(motionSentence(clock, moving, from, now)).toBe(
      "25 min of motion, this time since 14:35",
    );
  });

  it("stops calling motion current when quiet arrives at the current instant", () => {
    const spans = spansOf(
      history([
        [from - hour, "online", { motion: false }],
        [now - 25 * minute, "online", { motion: true }],
        [now, "online", { motion: false }],
      ]),
      from,
      now,
    );
    expect(motionSentence(clock, spans, from, now)).toBe(
      "25 min of motion, the last at 15:00",
    );
  });

  it("says when there was none, or nothing was heard", () => {
    const quiet = spansOf(
      history([[from - hour, "online", { motion: false }]]),
      from,
      now,
    );
    expect(motionSentence(clock, quiet, from, now)).toBe(
      "No motion in the last 24 hours",
    );
    expect(motionSentence(clock, [], from, now)).toBe(
      "Nothing read in the last 24 hours",
    );
  });
});

describe("a room's day", () => {
  const at = (minutes: number) => from + minutes * minute;
  const read = (spans: ReturnType<typeof roomSpans>) =>
    spans.map((span) => [
      (span.from - from) / minute,
      motionSpanText("en", span),
    ]);

  it("is motion while any of its sensors saw it, and quiet while none did", () => {
    const door = spansOf(
      history([
        [from - hour, "online", { motion: false }],
        [at(60), "online", { motion: true }],
        [at(90), "online", { motion: false }],
      ]),
      from,
      now,
    );
    const desk = spansOf(
      history([
        [from - hour, "online", { motion: false }],
        [at(80), "online", { motion: true }],
        [at(120), "online", { motion: false }],
        [at(600), "online", { motion: true }],
        [at(610), "online", { motion: false }],
      ]),
      from,
      now,
    );
    expect(read(roomSpans([door, desk], from, now))).toEqual([
      [0, "Quiet"],
      [60, "Motion"],
      [120, "Quiet"],
      [600, "Motion"],
      [610, "Quiet"],
    ]);
  });

  it("knows a time while one sensor knew it, and is offline only while all were", () => {
    const door = spansOf(
      history([
        [from - hour, "online", { motion: false }],
        [at(100), "offline", { motion: false }],
        [at(200), "online", { motion: false }],
      ]),
      from,
      now,
    );
    // Its first report came at 150 minutes, and it went offline at 180.
    const desk = spansOf(
      history([
        [at(150), "online", { motion: true }],
        [at(180), "offline", { motion: true }],
      ]),
      from,
      now,
    );
    expect(read(roomSpans([door, desk], from, now))).toEqual([
      [0, "Quiet"],
      [100, "Not known"],
      [150, "Motion"],
      [180, "Offline"],
      [200, "Quiet"],
    ]);
    expect(read(roomSpans([], from, now))).toEqual([[0, "Not known"]]);
  });
});

describe("a motion sensor's week", () => {
  it("counts motion from the hourly roll-ups of motion", () => {
    const start = new Date(clock.startOfDay(now, 1) + 9 * hour).toISOString();
    const days = daysOf(
      clock,
      {
        fields: {
          motion: [{ start, mean: 0.5, min: 0, max: 1, seconds: 3600 }],
        },
      },
      [],
      now,
      "motion",
    );
    expect(days.at(-2)).toEqual({
      start: clock.startOfDay(now, 1),
      on: 1800,
      known: 3600,
    });
  });

  const week = (on: (number | null)[]): Day[] =>
    on.map((seconds, index) => ({
      start: clock.startOfDay(now, 6 - index),
      on: seconds ?? 0,
      known: seconds === null ? 0 : 86_400,
    }));

  it("says about how long a day, over the days that have ended", () => {
    expect(
      motionWeekHeadline(
        clock,
        week([2, 5.8, 6.4, 5.9, 6.6, 4.2, 1].map((h) => h * 3600)),
        now,
      ),
    ).toBe("About 5 h a day");
    expect(
      motionWeekHeadline(
        clock,
        week([null, null, null, null, null, 2400, 0]),
        now,
      ),
    ).toBe("About 40 min a day");
    expect(
      motionWeekHeadline(
        clock,
        week([null, null, null, null, null, 20, 0]),
        now,
      ),
    ).toBe("Under a minute a day");
  });

  it("says today's until a day has ended, or since when there has been none", () => {
    expect(
      motionWeekHeadline(
        clock,
        week([null, null, null, null, null, null, 45 * 60]),
        now,
      ),
    ).toBe("45 min today");
    expect(motionWeekHeadline(clock, week([0, 0, 0, 0, 0, 0, 0]), now)).toBe(
      "No motion all week",
    );
    expect(
      motionWeekHeadline(
        clock,
        week([null, null, null, null, null, null, 0]),
        now,
      ),
    ).toBe("No motion today");
    expect(motionWeekHeadline(clock, week(Array(7).fill(null)), now)).toBe(
      "Not known yet",
    );
  });
});
