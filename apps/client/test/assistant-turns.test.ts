import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import {
  gaveUp,
  givenUpAfterMs,
  heard,
  isRunning,
  noTurns,
  notSent,
  sent,
  taken,
} from "../src/assistant/turns";
import { assistantWords } from "../src/assistant/words";

// The chat's exchanges follow the core's events for each request, which
// can come before the core's answer to the send has said its id.

const thread = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

describe("the chat's turns", () => {
  it("takes a request's events that came before its id", () => {
    let state = sent(noTurns(), "Turn off the Office lights", 0);
    state = heard(state, thread, "r1", {
      kind: "taken",
      text: "Turn off the Office lights",
      how: "typed",
      from: { kind: "client", name: "Kitchen Tablet" },
      at: "2026-12-05T10:00:00.000Z",
    });
    state = heard(state, thread, "r1", { kind: "asking", model: "Qwen3 8B" });
    expect(state.turns[0]!.model).toBeUndefined();
    state = taken(state, 1, "r1", thread);
    expect(state.turns[0]).toMatchObject({ request: "r1", model: "Qwen3 8B" });
    expect(state.thread).toBe(thread);
    expect(state.early.size).toBe(0);

    state = heard(state, thread, "r1", {
      kind: "reply",
      reply: { text: "I turned off the Office lights.", confirmation: true },
    });
    state = heard(state, thread, "r1", { kind: "ended", why: "done" });
    expect(state.turns[0]!.reply?.text).toBe("I turned off the Office lights.");
    expect(isRunning(state.turns[0]!)).toBe(false);
  });

  it("leaves other conversations' requests alone", () => {
    let state = sent(noTurns(), "Hello", 0);
    state = taken(state, 1, "r1", thread);
    state = heard(state, thread, "r1", { kind: "ended", why: "done" });
    // Nothing of this chat's is waiting for its id.
    state = heard(state, other, "r9", { kind: "working" });
    expect(state.early.size).toBe(0);
    state = sent(state, "Again", 1);
    state = heard(state, other, "r9", { kind: "working" });
    expect(state.early.size).toBe(0);
    state = heard(state, thread, "r2", { kind: "working" });
    expect([...state.early.keys()]).toEqual(["r2"]);
  });

  it("keeps the thread it was first given", () => {
    let state = sent(noTurns(), "One", 0);
    state = taken(state, 1, "r1", thread);
    state = sent(state, "Two", 1);
    state = taken(state, 2, "r2", other);
    expect(state.thread).toBe(thread);
  });

  it("marks a send that didn't get through with its code", () => {
    let state = sent(noTurns(), "Hello", 0);
    state = notSent(state, 1, "limited");
    expect(state.turns[0]!.notSent).toBe("limited");
    expect(isRunning(state.turns[0]!)).toBe(false);
  });

  it("ends what it never heard end once its time is past", () => {
    let state = sent(noTurns(), "One", 0);
    state = sent(state, "Two", 1_000);
    state = gaveUp(state, givenUpAfterMs);
    expect(state.turns.map((turn) => turn.ended)).toEqual([
      "timed_out",
      undefined,
    ]);
  });
});

describe("the chat's words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(assistantWords.en, assistantWords.de, []),
    ).toEqual([]);
  });
});
