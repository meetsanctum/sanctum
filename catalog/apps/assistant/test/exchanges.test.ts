import { describe, expect, it } from "vitest";

import {
  createExchange,
  exchangeLimits,
  latestFitting,
  sizeOf,
  type EarlierExchange,
} from "../src/exchanges.js";
import { json, testNow } from "./request-support.js";

const base: Omit<EarlierExchange, "tools"> = {
  asked: "what happened?",
  at: new Date(testNow).toISOString(),
  reply: null,
  cutOff: false,
  answeredIn: "local",
};

describe("an exchange's byte budget", () => {
  it("drops the oldest exchanges until their combined UTF-8 JSON fits", () => {
    const history = Array.from({ length: 6 }, (_, index) => ({
      ...base,
      asked: `question ${index}`,
      tools: [],
      reply: "語".repeat(4_000),
    }));
    expect(sizeOf(history)).toBeGreaterThan(exchangeLimits.bytes);
    const earlier = latestFitting([...history].reverse());
    expect(earlier).toEqual(history.slice(4));
    expect(sizeOf(earlier)).toBeLessThanOrEqual(exchangeLimits.bytes);
    expect(sizeOf(history.slice(3))).toBeGreaterThan(exchangeLimits.bytes);
  });

  it("bounds tool inputs and answers together, then makes room for the reply", () => {
    const recording = createExchange(base);
    // Each answer fits its own limit; together with the inputs they don't.
    for (let index = 0; index < 12; index += 1) {
      const answered = recording.tool("history", {
        index,
        query: "界".repeat(750),
      });
      answered(json({ entries: "答".repeat(800) }));
      expect(sizeOf(recording.exchange)).toBeLessThanOrEqual(
        exchangeLimits.bytes,
      );
    }
    const tools = recording.exchange.tools.length;
    expect(tools).toBeGreaterThan(0);
    expect(tools).toBeLessThan(12);
    expect(
      recording.exchange.tools.some(({ outcome }) => outcome === "too_long"),
    ).toBe(true);
    const reply = "語".repeat(4_000);
    recording.reply(reply);
    expect(recording.exchange.reply).toBe(reply);
    expect(recording.exchange.tools.length).toBeLessThan(tools);
    expect(sizeOf(recording.exchange)).toBeLessThanOrEqual(
      exchangeLimits.bytes,
    );

    const before = structuredClone(recording.exchange);
    recording.tool("history", { query: "界".repeat(exchangeLimits.bytes) })(
      json({ entries: [] }),
    );
    expect(recording.exchange).toEqual(before);
  });
});
