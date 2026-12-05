import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { earlierToolLimit } from "@meetsanctum/app-sdk";

import {
  createRequestWindows,
  windowLimits,
} from "../src/app-host/request-window.js";

// A thread's window keeps its last exchanges with the Assistant for 5
// minutes after its last request, within 6 exchanges and 32 KB, with long
// tool answers as stubs.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const asked = (earlier: { asked: string }[]) =>
  earlier.map((each) => each.asked);

describe("a thread's request window", () => {
  it("gives the last 6 exchanges, oldest first, for that thread only", () => {
    const windows = createRequestWindows();
    for (let index = 1; index <= 8; index += 1) {
      windows.begin("tablet", 1, `Request ${index}`);
    }

    const { earlier } = windows.begin("tablet", 1, "Request 9");
    expect(asked(earlier)).toEqual([
      "Request 3",
      "Request 4",
      "Request 5",
      "Request 6",
      "Request 7",
      "Request 8",
    ]);
    expect(windows.begin("phone", 1, "Hello").earlier).toEqual([]);
  });

  it("keeps a long answer as a stub, a refusal as one, and one still running as unknown", () => {
    const windows = createRequestWindows();
    const { exchange } = windows.begin("tablet", 1, "Look around");
    windows.tool(
      exchange,
      "home_overview",
      {},
    )({
      text: "x".repeat(windowLimits.answerBytes + 1),
      isError: false,
    });
    windows.tool(exchange, "lights", { on: true })(null);
    windows.tool(exchange, "history", {});
    windows.reply(exchange, "Here's the home.");

    const [shown] = windows.begin("tablet", 1, "And now?").earlier;
    expect(shown).toEqual({
      asked: "Look around",
      at: expect.any(String),
      tools: [
        {
          name: "home_overview",
          input: {},
          outcome: "too_long",
          isError: false,
        },
        {
          name: "lights",
          input: { on: true },
          outcome: "answered",
          text: "The call was refused.",
          isError: true,
        },
        { name: "history", input: {}, outcome: "unknown" },
      ],
      reply: "Here's the home.",
      cutOff: false,
    });
  });

  it("leaves out the oldest exchanges beyond 32 KB", () => {
    const windows = createRequestWindows();
    for (let index = 1; index <= 3; index += 1) {
      const { exchange } = windows.begin("tablet", 1, `Request ${index}`);
      // About 12 KB an exchange, each answer just under the stub's size.
      for (let call = 0; call < 3; call += 1) {
        windows.tool(
          exchange,
          "lights",
          {},
        )({
          text: "x".repeat(windowLimits.answerBytes - 100),
          isError: false,
        });
      }
    }

    const { earlier } = windows.begin("tablet", 1, "Request 4");
    expect(asked(earlier)).toEqual(["Request 2", "Request 3"]);
    expect(Buffer.byteLength(JSON.stringify(earlier))).toBeLessThanOrEqual(
      windowLimits.bytes,
    );
  });

  it("keeps longer lights answers within the replay limit", () => {
    const windows = createRequestWindows();
    const { exchange } = windows.begin("tablet", 1, "Dim the lights");
    const text = "x".repeat(4_700);
    windows.tool(exchange, "lights", {})({ text, isError: false });
    windows.tool(
      exchange,
      "lights",
      {},
    )({
      text: "x".repeat(8_001),
      isError: false,
    });

    const [shown] = windows.begin(
      "tablet",
      1,
      "Which lights did you dim?",
    ).earlier;
    expect(shown?.tools).toEqual([
      { name: "lights", input: {}, outcome: "answered", text, isError: false },
      { name: "lights", input: {}, outcome: "too_long", isError: false },
    ]);
  });

  it("keeps every previous light state when a large batch answer is compacted", () => {
    const windows = createRequestWindows();
    const { exchange } = windows.begin("tablet", 1, "Make the room purple");
    const lights = Array.from({ length: 60 }, (_, index) => ({
      device: `12345678-1234-5678-9012-${String(index).padStart(12, "0")}`,
      capability: "light",
      name: `Ceiling Light ${index + 1}`,
      result: "sent",
      before: {
        on: true,
        brightness: 45,
        colorMode: "color",
        hue: index,
        saturation: 100,
      },
      state: {
        on: true,
        brightness: 45,
        colorMode: "color",
        hue: 270,
        saturation: 100,
      },
    }));
    // One light whose state before doesn't read is left out, not the batch.
    const text = JSON.stringify({
      lights: [...lights, { device: "odd", capability: "light", before: 7 }],
    });
    expect(Buffer.byteLength(text)).toBeGreaterThan(
      windowLimits.lightsAnswerBytes,
    );
    windows.tool(exchange, "lights", {})({ text, isError: false });
    windows.reply(exchange, "The lights are purple.");

    const { earlier } = windows.begin("tablet", 1, "Put it back");
    expect(earlier[0]?.tools).toEqual([
      {
        name: "lights",
        input: {},
        outcome: "answered",
        text: JSON.stringify({
          lights: lights.map(({ device, capability, name, before }) => ({
            device,
            capability,
            name,
            before,
          })),
        }),
        isError: false,
      },
    ]);
    expect(Buffer.byteLength(JSON.stringify(earlier))).toBeLessThanOrEqual(
      windowLimits.bytes,
    );
  });

  it("bounds tool inputs and answers as they are recorded", () => {
    const windows = createRequestWindows();
    const { exchange } = windows.begin("tablet", 1, "Look around");
    const answer = {
      text: "x".repeat(windowLimits.answerBytes),
      isError: false,
    };
    windows.tool(exchange, "large", { text: "x".repeat(windowLimits.bytes) })(
      answer,
    );
    expect(exchange.tools).toHaveLength(0);

    for (let call = 0; call < 20; call += 1) {
      windows.tool(exchange, "small", { call })(answer);
    }
    expect(exchange.tools).toHaveLength(20);
    const { earlier } = windows.begin("tablet", 1, "And now?");
    expect(Buffer.byteLength(JSON.stringify(earlier))).toBeLessThanOrEqual(
      windowLimits.bytes,
    );
    expect(earlier[0]?.tools.some((tool) => tool.outcome === "too_long")).toBe(
      true,
    );

    const next = windows.begin("phone", 1, "Look around").exchange;
    for (let call = 0; call <= earlierToolLimit; call += 1) {
      windows.tool(next, "x", {});
    }
    expect(next.tools).toHaveLength(earlierToolLimit);
  });

  it("goes 5 minutes after the thread's last request, or as the Assistant runs anew", () => {
    const windows = createRequestWindows();
    windows.begin("tablet", 1, "First");
    vi.advanceTimersByTime(windowLimits.ms - 1);
    expect(asked(windows.begin("tablet", 1, "Second").earlier)).toEqual([
      "First",
    ]);

    vi.advanceTimersByTime(windowLimits.ms);
    expect(windows.begin("tablet", 1, "Third").earlier).toEqual([]);

    expect(windows.begin("tablet", 2, "Fourth").earlier).toEqual([]);
    windows.clear();
    expect(windows.begin("tablet", 2, "Fifth").earlier).toEqual([]);
  });

  it("counts an exchange's age from its reply, so a slow turn is still recent", () => {
    const windows = createRequestWindows();
    const { exchange } = windows.begin("speaker", 1, "Make it spooky");
    vi.advanceTimersByTime(90_000);
    windows.reply(exchange, "I made the Office orange.");
    vi.advanceTimersByTime(30_000);

    expect(
      asked(
        windows.begin("speaker", 1, "Brighter", windowLimits.withProviderMs)
          .earlier,
      ),
    ).toEqual(["Make it spooky"]);
  });

  it("says what's said next follows the model for a minute after it answered", () => {
    const windows = createRequestWindows();
    const follows = () =>
      windows.followsModel("speaker", 1, windowLimits.withProviderMs);
    expect(follows()).toBe(false);

    const known = windows.begin("speaker", 1, "Turn on the lights").exchange;
    windows.reply(known, "Done.");
    expect(follows()).toBe(false);

    const asking = windows.begin("speaker", 1, "Make it cosy").exchange;
    expect(follows()).toBe(false);
    vi.advanceTimersByTime(40_000);
    windows.reply(asking, "Should I turn on the ceiling light too?", true);
    vi.advanceTimersByTime(windowLimits.withProviderMs);
    expect(follows()).toBe(true);
    expect(windows.followsModel("speaker", 2, 60_000)).toBe(false);
    expect(windows.followsModel("tablet", 1, 60_000)).toBe(false);

    vi.advanceTimersByTime(1);
    expect(follows()).toBe(false);
  });
});
