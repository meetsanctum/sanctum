import {
  turnLimits,
  type AppDefinition,
  type RequestEvent,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oneMomentAfterMs } from "../src/speech/spoken.js";
import { setUp, type Announced } from "./requests-support.js";
import {
  driver,
  kinds,
  requestLines,
  setup,
} from "./spoken-requests-support.js";
import { deferredDelivery } from "./support.js";

// A smart speaker's request through the core's own requests, as every
// screen hears them: what the speaker plays and says follows the request's
// events, and the events go out for the speaker's as for a screen's.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

type Handler = NonNullable<AppDefinition["requests"]>;

function speaker(handler: Handler, options: Parameters<typeof setup>[0] = {}) {
  const core = setUp(handler);
  const speaking = setup({ ...options, requests: core.requests });
  const events = () => core.announced.map(({ event }) => event);
  return { ...core, ...speaking, events };
}

const ends = (announced: Announced[]) =>
  announced.flatMap(({ event }) => (event.kind === "ended" ? [event.why] : []));

const taken = (announced: Announced[]) =>
  announced.find(
    (
      given,
    ): given is Announced & {
      event: Extract<RequestEvent, { kind: "taken" }>;
    } => given.event.kind === "taken",
  );

describe("a smart speaker's request through the core", () => {
  it("says the Assistant's words in its run, as every screen hears the request", async () => {
    const { wake, steps, events, recorded, listening } = speaker(
      async (_ctx, request) => {
        await request.reply({ text: "It's 21 degrees in the Office." });
      },
    );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);

    expect(steps(opened.run)).toEqual([
      { step: "stopped" },
      { step: "heard", text: "turn off the lights" },
      {
        step: "reply",
        url: expect.stringContaining("/a/"),
        text: "It's 21 degrees in the Office.",
      },
    ]);
    expect(events()).toEqual([
      {
        kind: "taken",
        text: "turn off the lights",
        how: "spoken",
        from: { kind: "speaker", name: "Office Speaker" },
        at: expect.any(String),
      },
      { kind: "reply", reply: { text: "It's 21 degrees in the Office." } },
      { kind: "ended", why: "done" },
    ]);
    listening.close(driver, { run: opened.run, end: "played" });
    await vi.advanceTimersByTimeAsync(0);
    expect(requestLines(recorded)).toMatchObject([{ outcome: "ok" }]);
  });

  it("plays the success chime as the Assistant acts, in place of words that only confirm", async () => {
    const { wake, steps, events, replied, chimes, act, listening, recorded } =
      speaker(async (ctx, request) => {
        act(ctx);
        await request.reply({
          text: "Turned off the Office lights.",
          confirmation: true,
        });
      });
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);

    expect(chimes).toEqual(["device:speaker"]);
    expect(steps(opened.run).at(-1)).toEqual({
      step: "reply",
      url: "http://192.168.1.2:4180/a/success.flac",
      text: "",
    });
    expect(replied).toEqual([]);
    expect(kinds(steps(opened.run))).not.toContain("error");
    expect(events().map(({ kind }) => kind)).toEqual([
      "taken",
      "acting",
      "reply",
      "ended",
    ]);
    listening.close(driver, { run: opened.run, end: "played" });
    await vi.advanceTimersByTimeAsync(0);
    expect(requestLines(recorded)).toMatchObject([{ outcome: "ok" }]);
  });

  it("says one moment in the home's language 5 s after listening stops, then the reply", async () => {
    const answer = deferredDelivery();
    const { wake, steps, events, announced, spokenLate, listening, recorded } =
      speaker(
        async (_ctx, request) => {
          await answer.promise;
          await request.reply({ text: "Im Büro sind es 21 Grad." });
        },
        { language: "de" },
      );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs - 1);
    expect(kinds(steps(opened.run))).toEqual(["stopped", "heard"]);

    await vi.advanceTimersByTimeAsync(1);
    expect(steps(opened.run).at(-1)).toMatchObject({
      step: "reply",
      text: "Einen Moment",
    });
    expect(events().map(({ kind }) => kind)).toEqual(["taken", "working"]);
    listening.close(driver, { run: opened.run, end: "played" });

    answer.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(spokenLate).toMatchObject([
      { text: "Im Büro sind es 21 Grad.", language: "de", finishing: true },
    ]);
    expect(ends(announced)).toEqual(["done"]);
    expect(requestLines(recorded)).toMatchObject([
      { outcome: "ok", detail: { lateReplyMs: expect.any(Number) } },
    ]);
  });

  it("says it didn't work once the request's time runs out", async () => {
    const { wake, steps, announced, spokenLate, listening, recorded } = speaker(
      () => new Promise(() => {}),
    );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    expect(steps(opened.run).at(-1)).toMatchObject({ text: "One moment" });
    listening.close(driver, { run: opened.run, end: "played" });

    await vi.advanceTimersByTimeAsync(turnLimits.turnMs);
    expect(spokenLate).toMatchObject([
      { text: "Sorry, that didn't work", problem: true },
    ]);
    expect(ends(announced)).toEqual(["timed_out"]);
    expect(requestLines(recorded)).toMatchObject([
      { outcome: "failed", reason: "failed" },
    ]);
  });

  it("goes quiet when someone presses Stop on a screen", async () => {
    const { wake, steps, announced, requests, spokenLate, errorChimes } =
      speaker(() => new Promise(() => {}));
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);

    expect(requests.stop(taken(announced)!.request)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(steps(opened.run)).toEqual([
      { step: "stopped" },
      { step: "heard", text: "turn off the lights" },
      { step: "done" },
    ]);
    expect(ends(announced)).toEqual(["stopped"]);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    expect(spokenLate).toEqual([]);
    expect(errorChimes).toEqual([]);
  });

  it("says nothing more once Stop comes after one moment", async () => {
    const { wake, steps, announced, requests, spokenLate, listening } = speaker(
      () => new Promise(() => {}),
    );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    expect(steps(opened.run).at(-1)).toMatchObject({ text: "One moment" });
    listening.close(driver, { run: opened.run, end: "played" });

    expect(requests.stop(taken(announced)!.request)).toBe(true);
    await vi.advanceTimersByTimeAsync(turnLimits.turnMs);
    expect(spokenLate).toEqual([]);
    expect(ends(announced)).toEqual(["stopped"]);
  });

  it("goes quiet when a screen goes on in its thread", async () => {
    const entered = deferredDelivery();
    let calls = 0;
    const { wake, steps, announced, requests, spokenLate, errorChimes } =
      speaker(async (_ctx, request) => {
        calls += 1;
        if (calls === 1) {
          entered.resolve();
          return new Promise(() => {});
        }
        await request.reply({ text: "Done." });
      });
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await entered.promise;

    const thread = taken(announced)!.thread;
    requests.start({
      actor: { kind: "client", id: "tablet" },
      key: "tablet",
      thread,
      who: { clientId: "tablet" },
      asked: {
        text: "Turn them on again",
        language: "en",
        how: "typed",
        room: null,
        from: { kind: "client", name: "Tablet" },
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ends(announced)).toEqual(["taken_over", "done"]);
    expect(steps(opened.run).at(-1)).toEqual({ step: "done" });
    expect(kinds(steps(opened.run))).not.toContain("reply");
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    expect(spokenLate).toEqual([]);
    expect(errorChimes).toEqual([]);
  });

  it("listens again after a question back that comes after one moment", async () => {
    const answer = deferredDelivery();
    const { wake, steps, spokenLate, listening } = speaker(
      async (_ctx, request) => {
        await answer.promise;
        await request.reply({
          text: "Which lamp? Desk Lamp or Floor Lamp.",
          ask: {
            question: "Which lamp?",
            several: false,
            options: [{ label: "Desk Lamp" }, { label: "Floor Lamp" }],
          },
        });
      },
    );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    expect(steps(opened.run).at(-1)).toMatchObject({ text: "One moment" });
    listening.close(driver, { run: opened.run, end: "played" });

    answer.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(spokenLate).toMatchObject([
      { text: "Which lamp? Desk Lamp or Floor Lamp.", listensAgain: true },
    ]);
  });

  it("says a question back with the answers it offers, then listens again", async () => {
    const { wake, steps } = speaker(async (_ctx, request) => {
      await request.reply({
        text: "Which lamp? Desk Lamp or Floor Lamp.",
        ask: {
          question: "Which lamp?",
          several: false,
          options: [{ label: "Desk Lamp" }, { label: "Floor Lamp" }],
        },
      });
    });
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);

    expect(steps(opened.run).at(-1)).toEqual({
      step: "reply",
      url: expect.any(String),
      text: "Which lamp? Desk Lamp or Floor Lamp.",
      listensAgain: true,
    });
  });
});
