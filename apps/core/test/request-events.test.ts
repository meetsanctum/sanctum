import {
  turnLimits,
  type RequestEvent,
  type RequestStep,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { speakerThreadMs, workingAfterMs } from "../src/app-host/requests.js";
import { setUp, type Announced } from "./requests-support.js";
import { deferredDelivery } from "./support.js";

// What happens to a request goes out as its events, for every screen
// showing its thread: taken, asking the AI model, still working, acting,
// the reply and how it ended.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const kinds = (announced: Announced[]) =>
  announced.map(({ event }) => event.kind);

const endsOf = (announced: Announced[]) =>
  announced
    .map(({ request, event }) => ({ request, event }))
    .filter(
      (
        given,
      ): given is {
        request: string;
        event: Extract<RequestEvent, { kind: "ended" }>;
      } => given.event.kind === "ended",
    )
    .map(({ request, event }) => ({ request, why: event.why }));

const qwen = { name: "Office Mac", model: "Qwen3 8B", inHome: true };

describe("a request's events", () => {
  it("go out as taken, asking the model, acting, the reply and, last, how it ended", async () => {
    const { requests, announced, turn, turnOf, act } = setUp(
      async (ctx, request) => {
        const model = turnOf(ctx);
        const first = model.open({}, vi.fn());
        await model.read(first, 0);
        act(ctx);
        // A second answer of the model's is still the same asking.
        const second = model.open({}, vi.fn());
        await model.read(second, 0);
        act(ctx);
        await request.reply({ text: "I turned off Desk Lamp." });
      },
      { source: () => qwen },
    );
    turn.read.mockResolvedValue([
      { type: "end", stop: "done", tokens: { read: 1, written: 1 } },
    ]);

    const at = new Date().toISOString();
    const started = requests.start({
      actor: { kind: "client", id: "tablet" },
      key: "tablet",
      who: { clientId: "tablet" },
      asked: {
        text: "Turn off the Office lights",
        language: "en",
        how: "typed",
        room: null,
        from: { kind: "client", name: "Kitchen Tablet" },
      },
    });
    await expect(started.reply).resolves.toEqual({
      text: "I turned off Desk Lamp.",
    });
    await vi.waitFor(() => expect(kinds(announced)).toContain("ended"));

    expect(announced).toEqual([
      {
        thread: started.thread,
        request: started.request,
        event: {
          kind: "taken",
          text: "Turn off the Office lights",
          how: "typed",
          from: { kind: "client", name: "Kitchen Tablet" },
          at,
        },
      },
      expect.objectContaining({ event: { kind: "asking", model: "Qwen3 8B" } }),
      expect.objectContaining({ event: { kind: "acting" } }),
      expect.objectContaining({
        event: { kind: "reply", reply: { text: "I turned off Desk Lamp." } },
      }),
      expect.objectContaining({ event: { kind: "ended", why: "done" } }),
    ]);
    expect(new Set(announced.map(({ thread }) => thread)).size).toBe(1);
  });

  it("pass on the steps the Assistant lists as it goes, until its reply", async () => {
    const thinking: RequestStep = { kind: "thinking", state: "running" };
    const turnedOff: RequestStep = {
      kind: "action",
      does: "change",
      state: "done",
      text: "Turned off the Office lights",
      icon: { kind: "category", category: "lights" },
      devices: [{ name: "Desk Lamp", before: "on", after: "off" }],
    };
    const { ask, announced } = setUp(async (_ctx, request) => {
      await request.progress([thinking]);
      await request.progress([turnedOff]);
      await request.reply({ text: "Done.", steps: [turnedOff] });
      // Nothing hears it after the reply.
      await request.progress([thinking]);
    });

    await expect(ask()).resolves.toEqual({
      text: "Done.",
      steps: [turnedOff],
    });
    await vi.waitFor(() => expect(kinds(announced)).toContain("ended"));
    expect(announced.map(({ event }) => event)).toEqual([
      expect.objectContaining({ kind: "taken" }),
      { kind: "steps", steps: [thinking] },
      { kind: "steps", steps: [turnedOff] },
      { kind: "reply", reply: { text: "Done.", steps: [turnedOff] } },
      { kind: "ended", why: "done" },
    ]);
  });

  it("announce asking once a model name is available", async () => {
    let source: typeof qwen | null = null;
    const { ask, announced, turnOf } = setUp(
      async (ctx, request) => {
        const model = turnOf(ctx);
        model.open({}, vi.fn());
        expect(kinds(announced)).toEqual(["taken"]);
        source = qwen;
        model.open({}, vi.fn());
        model.open({}, vi.fn());
        await request.reply({ text: "Hi." });
      },
      { source: () => source },
    );

    await expect(ask()).resolves.toEqual({ text: "Hi." });
    expect(
      announced
        .map(({ event }) => event)
        .filter(({ kind }) => kind === "asking"),
    ).toEqual([{ kind: "asking", model: qwen.model }]);
  });

  it("say it's still working once 5 s pass without a reply, and not once it replied", async () => {
    const releaseSlow = deferredDelivery();
    const releaseFast = deferredDelivery();
    const { ask, announced } = setUp(async (ctx, request) => {
      if (ctx.actor.id === "tablet") await releaseSlow.promise;
      await request.reply({ text: "Hi." });
      if (ctx.actor.id === "phone") await releaseFast.promise;
    });

    const slow = ask();
    await vi.advanceTimersByTimeAsync(workingAfterMs - 1);
    expect(kinds(announced)).toEqual(["taken"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(kinds(announced)).toEqual(["taken", "working"]);
    releaseSlow.resolve();
    await slow;

    await ask("phone");
    const fast = announced
      .filter(({ event }) => event.kind === "taken")
      .at(-1)!;
    await vi.advanceTimersByTimeAsync(workingAfterMs * 2);
    expect(
      kinds(announced.filter(({ request }) => request === fast.request)),
    ).toEqual(["taken", "reply"]);
    releaseFast.resolve();
  });

  it("count a spoken request's 5 s from when listening stopped", async () => {
    const release = deferredDelivery();
    const { requests, announced } = setUp(async () => {
      await release.promise;
    });

    void requests.start({
      actor: { kind: "device", id: "speaker" },
      key: "speaker",
      workingFrom: Date.now() - 3_000,
      who: { actor: "speaker:speaker" },
      asked: {
        text: "Make it cosy in here",
        language: "en",
        how: "spoken",
        room: null,
        from: { kind: "speaker", name: "Office Speaker" },
      },
    });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(kinds(announced)).toEqual(["taken"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(kinds(announced)).toEqual(["taken", "working"]);
    release.resolve();
  });
});

describe("threads", () => {
  it("let a newer request take over only in its own thread", async () => {
    const aborted: string[] = [];
    const entered: string[] = [];
    const release = deferredDelivery();
    const { ask, requests, announced } = setUp(async (_ctx, request) => {
      entered.push(request.thread);
      request.signal.addEventListener("abort", () =>
        aborted.push(request.thread),
      );
      await release.promise;
    });

    const first = ask();
    await vi.advanceTimersByTimeAsync(0);
    const [taken] = announced;
    const start = (key: string, thread?: string) =>
      requests.start({
        actor: { kind: "client", id: key },
        key,
        thread,
        who: { clientId: key },
        asked: {
          text: "Is the back door shut?",
          language: "en",
          how: "typed",
          room: null,
          from: { kind: "client", name: "Tablet" },
        },
      });
    // The same screen in a new conversation leaves the first running.
    const elsewhere = start("tablet");
    await vi.advanceTimersByTimeAsync(0);
    expect(elsewhere.thread).not.toBe(taken!.thread);
    expect(aborted).toEqual([]);

    const limited = start("tablet");
    await expect(limited.reply).rejects.toMatchObject({ code: "limited" });
    expect(
      announced.filter(({ request }) => request === limited.request),
    ).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({ kind: "taken" }),
      }),
      expect.objectContaining({ event: { kind: "ended", why: "limited" } }),
    ]);
    expect(entered).toEqual([taken!.thread, elsewhere.thread]);

    const phone = start("phone");
    await vi.advanceTimersByTimeAsync(0);
    const refused = start("tablet", phone.thread);
    await expect(refused.reply).rejects.toMatchObject({ code: "limited" });
    expect(aborted).toEqual([]);
    expect(entered).toEqual([taken!.thread, elsewhere.thread, phone.thread]);

    // A request in the first's thread takes over from it.
    const third = ask();
    await expect(first).resolves.toBeNull();
    expect(aborted).toEqual([taken!.thread]);
    expect(endsOf(announced)).toEqual([
      { request: limited.request, why: "limited" },
      { request: refused.request, why: "limited" },
      { request: taken!.request, why: "taken_over" },
    ]);
    release.resolve();
    await third;
    await elsewhere.reply;
    await phone.reply;
  });

  it("keep a smart speaker in one thread while it's asked within 2 minutes", async () => {
    const { speak, announced } = setUp(async (_ctx, request) => {
      await request.reply({ text: "Done." });
    });
    const threads = () =>
      announced
        .filter(({ event }) => event.kind === "taken")
        .map(({ thread }) => thread);

    await speak();
    await vi.advanceTimersByTimeAsync(speakerThreadMs - 1);
    const heardAt = Date.now();
    await vi.advanceTimersByTimeAsync(2);
    await speak("speaker", heardAt);
    await vi.advanceTimersByTimeAsync(speakerThreadMs + 1);
    await speak();
    await speak("Kitchen Speaker");

    const [first, second, third, kitchen] = threads();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
    expect(kitchen).not.toBe(third);
  });

  it("starts a new thread for a speaker heard again after it was removed", async () => {
    const { speak, requests } = setUp(async () => {});

    const first = requests.speakerConversation("speaker").thread;
    await speak("speaker", Date.now(), first);
    expect(requests.speakerConversation("speaker").thread).toBe(first);

    requests.forget("speaker");
    expect(requests.speakerConversation("speaker").thread).not.toBe(first);
  });
});

describe("how a request ends", () => {
  it("fails when its handler rejects without giving a reason", async () => {
    const { ask, announced } = setUp(() => Promise.reject());

    await expect(ask()).resolves.toBeNull();
    expect(endsOf(announced).map(({ why }) => why)).toEqual(["failed"]);
  });

  it("is unavailable when the speaker disconnects", async () => {
    const cancel = new AbortController();
    const entered = deferredDelivery();
    const { requests, announced } = setUp(async () => {
      entered.resolve();
      await new Promise(() => {});
    });
    const started = requests.start({
      actor: { kind: "device", id: "speaker" },
      key: "speaker",
      who: { actor: "speaker:speaker" },
      signal: cancel.signal,
      asked: {
        text: "Hello",
        language: "en",
        how: "spoken",
        room: null,
        from: { kind: "speaker", name: "Speaker" },
      },
    });

    await entered.promise;
    cancel.abort("unavailable");
    await expect(started.reply).resolves.toBeNull();
    expect(endsOf(announced)).toEqual([
      { request: started.request, why: "unavailable" },
    ]);
  });

  it("is stopped when someone presses Stop, and only while it runs", async () => {
    const aborted = vi.fn();
    const entered = deferredDelivery();
    const { requests, announced } = setUp(async (_ctx, request) => {
      request.signal.addEventListener("abort", aborted, { once: true });
      entered.resolve();
      await new Promise(() => {});
    });

    const started = requests.start({
      actor: { kind: "client", id: "tablet" },
      key: "tablet",
      who: { clientId: "tablet" },
      asked: {
        text: "Turn off everything downstairs",
        language: "en",
        how: "typed",
        room: null,
        from: { kind: "client", name: "Tablet" },
      },
    });
    await entered.promise;

    expect(requests.stop(started.request)).toBe(true);
    await expect(started.reply).resolves.toBeNull();
    expect(aborted).toHaveBeenCalledOnce();
    expect(endsOf(announced)).toEqual([
      { request: started.request, why: "stopped" },
    ]);
    expect(requests.stop(started.request)).toBe(false);
    expect(requests.stop("not-a-request")).toBe(false);
  });

  it("times out once the turn's time is up", async () => {
    const { ask, announced } = setUp(async () => {
      await new Promise(() => {});
    });

    const answered = ask();
    await vi.advanceTimersByTimeAsync(turnLimits.turnMs);

    await expect(answered).resolves.toBeNull();
    expect(endsOf(announced).map(({ why }) => why)).toEqual(["timed_out"]);
  });

  it("is unavailable when the Assistant doesn't come back to answer it", async () => {
    const { ask, arrives, announced } = setUp(
      async (_ctx, request) => {
        await request.reply({ text: "Hi." });
      },
      { accepts: () => false },
    );
    arrives.mockResolvedValue(false);

    await expect(ask()).rejects.toMatchObject({ code: "unavailable" });
    expect(kinds(announced)).toEqual(["taken", "ended"]);
    expect(endsOf(announced).map(({ why }) => why)).toEqual(["unavailable"]);
  });

  it("is refused at once when the screen's limit a minute is used up", async () => {
    const { ask, announced } = setUp(async (_ctx, request) => {
      await request.reply({ text: "Hi." });
    });

    for (let asked = 0; asked < 12; asked += 1) await ask();
    await expect(ask()).rejects.toMatchObject({ code: "limited" });
    expect(kinds(announced).filter((kind) => kind === "taken")).toHaveLength(
      12,
    );
  });
});

describe("a request the core ends itself", () => {
  it("changes the history key when access shrinks, not when the model changes", async () => {
    const keys: (string | undefined)[] = [];
    const { ask, requests } = setUp(async (_ctx, request) => {
      keys.push(request.historyKey);
      await request.reply({ text: "Hi." });
    });
    await ask();
    await ask();
    expect(keys[0]).toEqual(expect.any(String));
    expect(keys[1]).toBe(keys[0]);
    requests.revoke("model");
    await ask();
    expect(keys[2]).toBe(keys[0]);
    requests.revoke("access");
    await ask();
    expect(keys[3]).toEqual(expect.any(String));
    expect(keys[3]).not.toBe(keys[0]);
    await ask();
    expect(keys[4]).toBe(keys[3]);
  });

  it("is unavailable, not taken over, when the model changes under it", async () => {
    const entered = deferredDelivery();
    const { ask, requests, announced } = setUp(async () => {
      entered.resolve();
      await new Promise(() => {});
    });

    const answered = ask();
    await entered.promise;
    requests.revoke("model");

    await expect(answered).resolves.toBeNull();
    expect(endsOf(announced).map(({ why }) => why)).toEqual(["unavailable"]);
  });
});
