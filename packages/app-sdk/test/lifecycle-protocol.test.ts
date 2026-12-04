import { describe, expect, it } from "vitest";

import { isNotReady, NotReady, notReadyWords } from "../src/index.js";
import { callBodySchema, failureOf, outcomeSchema } from "../src/protocol.js";

describe("lifecycle calls", () => {
  it.each([undefined, ""])(
    "refuses an update without its previous version (%s)",
    (from) => {
      expect(
        callBodySchema.safeParse({ kind: "start", reason: "updated", from })
          .success,
      ).toBe(false);
    },
  );

  it("accepts an update with its previous version", () => {
    expect(
      callBodySchema.parse({ kind: "start", reason: "updated", from: "1.0.0" }),
    ).toEqual({ kind: "start", reason: "updated", from: "1.0.0" });
  });
});

describe("a start that isn't ready", () => {
  const words = { en: "Waiting for Zigbee2MQTT", de: "Wartet auf Zigbee2MQTT" };

  it("says what it waits for in each language, and in English for logs", () => {
    const failure = failureOf(new NotReady(words), "not_ready");
    expect(outcomeSchema.parse(failure)).toEqual({
      ok: false,
      code: "not_ready",
      message: "Waiting for Zigbee2MQTT",
      words,
    });
  });

  it("says it in English from an SDK before words", () => {
    const older = Object.assign(new Error("Waiting for Zigbee2MQTT"), {
      name: "NotReady",
    });
    expect(isNotReady(older)).toBe(true);
    expect(notReadyWords(older)).toBe("Waiting for Zigbee2MQTT");
    expect(failureOf(older, "not_ready")).toEqual({
      ok: false,
      code: "not_ready",
      message: "Waiting for Zigbee2MQTT",
      words: "Waiting for Zigbee2MQTT",
    });
  });

  it("clips an overlong reason in each language before sending it", () => {
    const en = "x".repeat(4_096);
    const de = "ä".repeat(4_096);
    const error = new NotReady({ en: `${en}x`, de: `${de}ä` });
    expect(outcomeSchema.parse(failureOf(error, "not_ready"))).toEqual({
      ok: false,
      code: "not_ready",
      message: en,
      words: { en, de },
    });
  });

  it("refuses words that aren't words", () => {
    expect(
      outcomeSchema.safeParse({
        ok: false,
        code: "not_ready",
        message: "Waiting",
        words: { de: "Wartet" },
      }).success,
    ).toBe(false);
  });
});
