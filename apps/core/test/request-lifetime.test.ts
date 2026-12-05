import { turnLimits, type AssistantRequestCall } from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ActionCallError } from "../src/app-host/errors.js";
import { withOpenSpeech } from "../src/speech/open-speech.js";
import { setUp } from "./requests-support.js";
import { deferredDelivery, deferredResult } from "./support.js";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Assistant request admission and lifetime", () => {
  it("gives a request only the last minute's exchanges while the model is an online provider's", async () => {
    let inHome = true;
    const seen: AssistantRequestCall["earlier"][] = [];
    const { ask } = setUp(
      async (_ctx, request) => {
        seen.push(request.earlier);
        await request.reply({ text: "Done." });
      },
      { source: () => ({ name: "OpenRouter", model: "Haiku", inHome }) },
    );

    await ask();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await ask();
    inHome = false;
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await ask();
    await vi.advanceTimersByTimeAsync(30_000);
    await ask();

    // A model in the home gets the last 5 minutes; a provider only a
    // follow-up's.
    expect(seen.map((earlier) => earlier.length)).toEqual([0, 1, 0, 1]);
  });

  it("says what's said next follows the model for a minute after it answered", async () => {
    let asksModel = true;
    const { speak, requests, turn, turnOf } = setUp(async (ctx, request) => {
      if (asksModel) {
        const model = turnOf(ctx);
        const handle = model.open({}, vi.fn());
        await model.read(handle, 0);
      }
      await request.reply({ text: "Should the ceiling light come on too?" });
    });
    turn.read.mockResolvedValue([
      { type: "text", text: "Should the ceiling light come on too?" },
      { type: "end", stop: "done", tokens: { read: 1, written: 1 } },
    ]);
    expect(requests.speakerConversation("speaker").followsModel).toBe(false);

    await speak();
    expect(turn.open).toHaveBeenCalledOnce();
    expect(requests.speakerConversation("speaker").followsModel).toBe(true);
    expect(requests.speakerConversation("other-speaker").followsModel).toBe(
      false,
    );
    await vi.advanceTimersByTimeAsync(60_001);
    expect(requests.speakerConversation("speaker").followsModel).toBe(false);

    await speak();
    asksModel = false;
    await speak();
    // A known command after the model's answer: what follows it doesn't.
    expect(requests.speakerConversation("speaker").followsModel).toBe(false);
  });

  it("does not enter follow-up recognition during a model request or after an outage reply", async () => {
    const entered = deferredDelivery();
    const release = deferredDelivery();
    const { speak, requests, turn, turnOf } = setUp(async (ctx, request) => {
      const model = turnOf(ctx);
      const handle = model.open({}, vi.fn());
      await model.read(handle, 0);
      await request.reply({
        text: "The model isn't answering.",
        problem: true,
      });
    });
    turn.read.mockImplementation(async () => {
      entered.resolve();
      await release.promise;
      return [
        { type: "text", text: "The forecast is" },
        { type: "end", stop: "unavailable", tokens: { read: 0, written: 0 } },
      ];
    });

    const reply = speak();
    await entered.promise;
    expect(requests.speakerConversation("speaker").followsModel).toBe(false);
    release.resolve();
    await expect(reply).resolves.toMatchObject({ problem: true });
    expect(requests.speakerConversation("speaker").followsModel).toBe(false);
  });

  it.each([true, false])(
    "checks open speech after a tool-only question with choices shown: %s",
    async (structured) => {
      const question = "Which lamp?";
      const options = structured
        ? [
            { label: "Desk Lamp", detail: "Office" },
            { label: "Desk Lamp", detail: "Living Room" },
          ]
        : [];
      const seen: AssistantRequestCall["earlier"][] = [];
      const { speak, requests, turn, turnOf } = setUp(async (ctx, request) => {
        seen.push(request.earlier);
        const model = turnOf(ctx);
        const handle = model.open({}, vi.fn());
        await model.read(handle, 0);
        await request.reply({
          text: question,
          ...(structured ? { ask: { question, options, several: false } } : {}),
        });
      });
      turn.read.mockResolvedValue([
        {
          type: "tool",
          id: "ask-1",
          name: "ask",
          input: { question, options },
        },
        { type: "end", stop: "tool", tokens: { read: 1, written: 1 } },
      ]);
      await speak();
      const { thread, followsModel } = requests.speakerConversation("speaker");
      const transcribe = withOpenSpeech(
        async () => ({ text: "turn off the lights" }),
        { hear: async () => "the second one" },
        () => {},
      );
      await expect(
        transcribe({
          sound: (async function* () {
            yield Buffer.alloc(32);
          })(),
          language: "en",
          signal: new AbortController().signal,
          stopListening: () => {},
          followsModel,
        }),
      ).resolves.toMatchObject({ text: "the second one" });
      await speak("speaker", Date.now(), thread);
      expect(seen[1]?.[0]?.reply).toBe(
        structured
          ? "Which lamp? Desk Lamp (Office) or Desk Lamp (Living Room)."
          : question,
      );
    },
  );

  it("keeps the online conversation recent at the wake even after slow recognition", async () => {
    const seen: AssistantRequestCall["earlier"][] = [];
    const { speak, requests, turn, turnOf } = setUp(
      async (ctx, request) => {
        seen.push(request.earlier);
        const model = turnOf(ctx);
        const handle = model.open({}, vi.fn());
        await model.read(handle, 0);
        await request.reply({ text: "Should the ceiling light come on too?" });
      },
      { source: () => ({ name: "OpenRouter", model: "Haiku", inHome: false }) },
    );
    const pieces = [
      { type: "text", text: "Should the ceiling light come on too?" },
      { type: "end", stop: "done", tokens: { read: 1, written: 1 } },
    ] satisfies Awaited<ReturnType<typeof turn.read>>;
    turn.read.mockResolvedValue(pieces).mockImplementationOnce(async () => {
      await new Promise((done) => setTimeout(done, 90_000));
      return pieces;
    });

    const began = Date.now();
    const firstThread = requests.speakerConversation("speaker", began).thread;
    const first = speak("speaker", began, firstThread);
    await vi.advanceTimersByTimeAsync(90_000);
    await first;
    await vi.advanceTimersByTimeAsync(29_000);
    const wake = Date.now();
    const conversation = requests.speakerConversation("speaker", wake);
    expect(conversation).toEqual({ thread: firstThread, followsModel: true });

    await vi.advanceTimersByTimeAsync(2_000);
    const expired = requests.speakerConversation("speaker");
    expect(expired.thread).not.toBe(firstThread);
    expect(expired.followsModel).toBe(false);
    await speak("speaker", wake, conversation.thread);
    expect(seen[1]).toEqual([
      expect.objectContaining({
        reply: "Should the ceiling light come on too?",
      }),
    ]);

    const nextWake = Date.now();
    requests.revoke();
    await speak("speaker", nextWake);
    expect(seen[2]).toEqual([]);
  });

  it("ends a request under way, and forgets it, when something AI agents could use is switched off", async () => {
    const entered = deferredDelivery();
    const aborted = vi.fn();
    const seen: AssistantRequestCall["earlier"][] = [];
    const { ask, requests } = setUp(async (_ctx, request) => {
      seen.push(request.earlier);
      if (seen.length > 1) return;
      request.signal.addEventListener("abort", aborted, { once: true });
      entered.resolve();
      await new Promise(() => {});
    });

    const answered = ask();
    await entered.promise;
    requests.revoke();

    await expect(answered).resolves.toBeNull();
    expect(aborted).toHaveBeenCalledOnce();
    await ask();
    expect(seen[1]).toEqual([]);
  });

  it("expires individual exchanges while a provider's conversation continues", async () => {
    const seen: AssistantRequestCall["earlier"][] = [];
    const { ask } = setUp(
      async (_ctx, request) => {
        seen.push(request.earlier);
        await request.reply({ text: "Done." });
      },
      { source: () => ({ name: "OpenRouter", model: "Haiku", inHome: false }) },
    );

    const firstAt = new Date().toISOString();
    await ask();
    await vi.advanceTimersByTimeAsync(45_000);
    const secondAt = new Date().toISOString();
    await ask();
    await vi.advanceTimersByTimeAsync(45_000);
    await ask();

    expect(seen.map((earlier) => earlier.map(({ at }) => at))).toEqual([
      [],
      [firstAt],
      [secondAt],
    ]);
  });

  it("settles a stalled request at the deadline and refuses a late reply", async () => {
    const release = deferredDelivery();
    const late = deferredResult<unknown>();
    const aborted = vi.fn();
    let earlier: AssistantRequestCall["earlier"] | undefined;
    const { ask, turn } = setUp(async (_ctx, request) => {
      if (request.earlier.length) {
        earlier = request.earlier;
        return;
      }
      request.signal.addEventListener("abort", aborted, { once: true });
      await release.promise;
      try {
        await request.reply({ text: "Here." });
        late.resolve(undefined);
      } catch (error) {
        late.resolve(error);
      }
    });

    const answered = ask();
    await vi.advanceTimersByTimeAsync(turnLimits.turnMs - 1);
    expect(turn.end).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await expect(answered).resolves.toBeNull();
    expect(turn.end).toHaveBeenCalledOnce();
    expect(aborted).toHaveBeenCalledOnce();
    release.resolve();
    expect(await late.promise).toBeInstanceOf(Error);
    await ask();
    expect(earlier).toEqual([expect.objectContaining({ cutOff: false })]);
  });

  it("refuses a stalled request and closes its turn when the core stops", async () => {
    const entered = deferredDelivery();
    const release = deferredDelivery();
    const { ask, close, turn } = setUp(async () => {
      entered.resolve();
      await release.promise;
    });

    const answered = ask();
    await entered.promise;
    close();

    await expect(answered).rejects.toMatchObject({ code: "unavailable" });
    await expect(ask()).rejects.toMatchObject({ code: "unavailable" });
    expect(turn.end).toHaveBeenCalledOnce();
    release.resolve();
  });

  it("does not write an exchange queued before the Assistant restarted", async () => {
    const arriving = deferredDelivery();
    const entered = deferredDelivery();
    const seen = vi.fn();
    let running = false;
    const { ask, requests, entry } = setUp(
      async (_ctx, request) => {
        seen(request.earlier);
      },
      {
        accepts: () => running,
        async arrives() {
          entered.resolve();
          await arriving.promise;
          return true;
        },
      },
    );
    entry.runId = 1;
    const first = ask();
    await entered.promise;
    const second = ask();
    const third = ask();
    const stopped = expect(third).rejects.toMatchObject({
      code: "unavailable",
    });
    requests.stopped(entry);
    running = true;
    entry.runId = 2;
    arriving.resolve();

    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
    await stopped;
    await ask();
    expect(seen).toHaveBeenCalledExactlyOnceWith([]);
  });

  it.each([
    { settledEarly: false, outcome: "unknown" },
    { settledEarly: true, outcome: "answered" },
  ])(
    "shows an in-flight tool as $outcome after takeover",
    async ({ settledEarly, outcome }) => {
      const entered = deferredDelivery();
      const release = deferredDelivery();
      const seen = vi.fn();
      const { ask, record } = setUp(async (ctx, request) => {
        if (request.earlier.length > 0) {
          seen(request.earlier[0]?.tools);
          return;
        }
        const answered = record(ctx)("lights", { on: true });
        entered.resolve();
        await release.promise;
        answered({ text: "Done.", isError: false });
      });

      const first = ask();
      await entered.promise;
      const second = ask();
      await expect(first).resolves.toBeNull();
      await vi.advanceTimersByTimeAsync(settledEarly ? 1_000 : 1_999);
      expect(seen).not.toHaveBeenCalled();

      if (settledEarly) release.resolve();
      await vi.advanceTimersByTimeAsync(settledEarly ? 0 : 1);
      expect(seen).toHaveBeenCalledExactlyOnceWith([
        {
          name: "lights",
          input: { on: true },
          outcome,
          ...(settledEarly ? { text: "Done.", isError: false } : {}),
        },
      ]);
      release.resolve();
      await expect(second).resolves.toBeNull();
    },
  );

  it("reports a lost connection only when the request has no reply", async () => {
    const failure = new ActionCallError("unavailable");
    const stopped = setUp(async () => {
      throw failure;
    });
    await expect(stopped.ask()).rejects.toBe(failure);

    const answered = setUp(async (_ctx, request) => {
      await request.reply({ text: "Here." });
      throw failure;
    });
    await expect(answered.ask()).resolves.toEqual({ text: "Here." });
  });

  it("settles even when the turn and handler fail, keeping private text out of logs", async () => {
    const { ask, log, turn } = setUp(async () => {
      throw new Error("Private request");
    });
    turn.end.mockImplementation(() => {
      throw new Error("Private activity");
    });

    await expect(ask()).resolves.toBeNull();
    expect(log.mock.calls).toEqual([
      ["apps: sanctum.assistant could not close a request's turn"],
      ["apps: sanctum.assistant request failed"],
    ]);
  });

  it("refuses a request without waiting if the Assistant lacks its grant", async () => {
    const { ask, arrives, entry } = setUp(vi.fn(), { accepts: () => false });
    entry.granted = [];

    await expect(ask()).rejects.toMatchObject({ code: "unavailable" });
    expect(arrives).not.toHaveBeenCalled();
  });

  it.each(["off", "paused"])(
    "refuses requests while the Assistant is %s",
    async (state) => {
      const { ask, requests, arrives, entry } = setUp(vi.fn(), {
        accepts: () => false,
      });
      if (state === "off") entry.off = true;
      else {
        entry.manifest.permissions = [
          {
            id: "models.use",
            reason: "To answer.",
            needed: true,
            startsOn: false,
            asked: null,
          },
        ];
      }
      expect(requests.answers()).toBe(false);
      await expect(ask()).rejects.toMatchObject({ code: "unavailable" });
      expect(arrives).not.toHaveBeenCalled();
    },
  );

  it("drops the exchange for a speaker removed while the Assistant starts", async () => {
    const arriving = deferredDelivery();
    const seen = vi.fn();
    let running = false;
    const { requests } = setUp(async (_ctx, request) => seen(request.earlier), {
      accepts: () => running,
      arrives: async () => {
        await arriving.promise;
        return true;
      },
    });
    const ask = () =>
      requests.ask({
        actor: { kind: "device", id: "speaker" },
        key: "speaker",
        who: { actor: "speaker:speaker" },
        asked: {
          text: "Hello",
          language: "en",
          how: "spoken",
          room: null,
          from: { kind: "speaker", name: "Speaker" },
        },
      });
    expect(requests.answers()).toBe(true);
    const pending = ask();
    requests.forget("speaker");
    arriving.resolve();
    await expect(pending).resolves.toBeNull();

    running = true;
    await ask();
    expect(seen).toHaveBeenCalledExactlyOnceWith([]);
  });

  it("checks the client's credential after the Assistant is ready", async () => {
    const ready = deferredResult<boolean>();
    let running = false;
    const handler = vi.fn();
    const { ask } = setUp(handler, {
      accepts: () => running,
      arrives: () => ready.promise,
    });
    const denied = new Error("The client was revoked");
    const checkClient = vi.fn(() => {
      throw denied;
    });

    const answered = ask("tablet", checkClient);
    expect(checkClient).not.toHaveBeenCalled();
    running = true;
    ready.resolve(true);

    await expect(answered).rejects.toBe(denied);
    expect(handler).not.toHaveBeenCalled();
  });

  it("lets a client's newer request take over from one still running, beside another client's", async () => {
    const release = deferredDelivery();
    const seen: AssistantRequestCall[] = [];
    const { ask, turn } = setUp(async (_ctx, request) => {
      seen.push(request);
      await request.reply({ text: "Here." });
      if (seen.length === 1) await release.promise;
    });

    await expect(ask()).resolves.toEqual({ text: "Here." });
    await expect(ask("phone")).resolves.toEqual({ text: "Here." });
    expect(seen[0]!.signal.aborted).toBe(false);

    await expect(ask()).resolves.toEqual({ text: "Here." });
    expect(seen[0]!.signal.reason).toMatchObject({ code: "turn_ended" });
    await vi.advanceTimersByTimeAsync(0);
    expect(turn.end).toHaveBeenCalledTimes(3);
    expect(seen[2]!.earlier).toEqual([
      expect.objectContaining({ asked: "Hello", reply: "Here.", cutOff: true }),
    ]);
    // The phone's exchange is its own.
    expect(seen[1]!.earlier).toEqual([]);
    release.resolve();
  });

  it("limits how many clients can have a request under way together", async () => {
    const release = deferredDelivery();
    const { ask } = setUp(async () => release.promise);
    const pending = Array.from({ length: 4 }, (_, index) =>
      ask(`client-${index}`),
    );

    await expect(ask("tablet")).rejects.toMatchObject({ code: "limited" });

    release.resolve();
    await expect(Promise.all(pending)).resolves.toEqual([
      null,
      null,
      null,
      null,
    ]);
    await expect(ask("tablet")).resolves.toBeNull();
  });

  it("limits repeated requests per client and across the home", async () => {
    const { ask } = setUp(async () => {});

    for (let client = 0; client < 5; client += 1) {
      for (let request = 0; request < 12; request += 1) {
        await expect(ask(`client-${client}`)).resolves.toBeNull();
      }
      await expect(ask(`client-${client}`)).rejects.toMatchObject({
        code: "limited",
      });
    }
    await expect(ask("tablet")).rejects.toMatchObject({ code: "limited" });

    await vi.advanceTimersByTimeAsync(60_000);
    await expect(ask("tablet")).resolves.toBeNull();
    await expect(ask("client-0")).resolves.toBeNull();
  });
});
