import { afterEach, describe, expect, it, vi } from "vitest";

import { createAnnouncements } from "../src/speech/announcements.js";
import { createSpeech } from "../src/speech/speech.js";
import { oneMomentAfterMs } from "../src/speech/spoken.js";
import * as wyoming from "../src/speech/wyoming.js";
import {
  driver,
  kinds,
  requestLines,
  setup,
} from "./spoken-requests-support.js";
import { deferredResult } from "./support.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("reply timing for a smart speaker", () => {
  it.each([
    [null, "nothing-heard"],
    ["  ", "not-understood"],
  ] as const)(
    "ends with %s transcribed even after five seconds",
    async (heard, error) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      const transcript = deferredResult<string | null>();
      const { wake, asked, replied, recorded, runs, steps } = setup({
        transcript: transcript.promise,
      });
      const opened = await wake();
      if (!opened.accepted) throw new Error(opened.refusal);
      const { moments } = runs.get(opened.run)!;
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(oneMomentAfterMs + 1);
      expect(kinds(steps(opened.run))).toEqual(["stopped"]);
      expect(moments.heardWords).toBeNull();

      transcript.resolve(heard);
      await vi.advanceTimersByTimeAsync(0);
      expect(steps(opened.run)).toEqual([
        { step: "stopped" },
        { step: "error", error },
        { step: "done" },
      ]);
      expect(asked).toEqual([]);
      expect(replied).toEqual([]);
      expect(moments.heardWords).toBe(moments.heard + oneMomentAfterMs + 1);
      // Speech it doesn't know leaves one plain line; silence, none.
      expect(requestLines(recorded)).toMatchObject(
        heard === null
          ? []
          : [
              {
                outcome: "ok",
                reason: "not_understood",
                detail: { heardWordsMs: oneMomentAfterMs + 1 },
              },
            ],
      );
    },
  );

  it("says one moment after five seconds and queues the reply as soon as it comes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const transcript = deferredResult<string>();
    const { wake, asked, listening, spokenLate, recorded, runs, steps } = setup(
      {
        transcript: transcript.promise,
      },
    );
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);
    expect(kinds(steps(opened.run))).toEqual(["stopped"]);
    await vi.advanceTimersByTimeAsync(2_000);
    transcript.resolve("turn off the lights");
    await vi.advanceTimersByTimeAsync(2_999);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.request.workingFrom).toBe(
      runs.get(opened.run)!.moments.stoppedListening,
    );
    expect(kinds(steps(opened.run))).toEqual(["stopped", "heard"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(steps(opened.run).at(-1)).toMatchObject({
      step: "reply",
      text: "One moment",
    });
    asked[0]!.answer.resolve({ text: "Turned off the Office lights" });
    await vi.advanceTimersByTimeAsync(0);
    expect(kinds(steps(opened.run))).not.toContain("done");
    expect(spokenLate[0]).toMatchObject({
      device: "device:speaker",
      text: "Turned off the Office lights",
      language: "en",
      actor: { kind: "app", id: "sanctum.assistant" },
      finishing: true,
    });
    listening.close(driver, { run: opened.run, end: "played" });
    expect(requestLines(recorded)[0]).toMatchObject({
      outcome: "ok",
      detail: {
        heardWordsMs: 2_000,
        lateReplyMs: expect.any(Number),
        replyReadyMs: null,
        finishedPlayingMs: null,
      },
    });
  });

  it.each([false, true])(
    "speaks the choices in order, with a delayed reply: %s",
    async (delayed) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      const { wake, asked, listening, replied, spokenLate } = setup();
      const opened = await wake();
      if (!opened.accepted) throw new Error(opened.refusal);
      try {
        await vi.advanceTimersByTimeAsync(delayed ? oneMomentAfterMs + 1 : 0);
        const question = "Which lamp?";
        asked[0]!.answer.resolve({
          text: question,
          ask: {
            question,
            several: false,
            options: [
              { label: "Desk Lamp", detail: "Office" },
              { label: "Desk Lamp", detail: "Living Room" },
            ],
          },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect((delayed ? spokenLate : replied).at(-1)).toMatchObject({
          text: "Which lamp? Desk Lamp (Office) or Desk Lamp (Living Room).",
        });
      } finally {
        listening.close(driver, { run: opened.run, end: "played" });
      }
    },
  );

  it("withdraws a reply that is still being prepared at five seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const pending = deferredResult<void>();
    const prepare = vi.fn(async (text: string, _signal?: AbortSignal) => {
      if (text === "Done") await pending.promise;
    });
    const { wake, asked, steps, listening, spokenLate } = setup({ prepare });
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await vi.advanceTimersByTimeAsync(0);
    asked[0]!.answer.resolve({ text: "Done" });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(kinds(steps(opened.run))).not.toContain("reply");
    await vi.advanceTimersByTimeAsync(1);
    expect(prepare.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(steps(opened.run).at(-1)).toMatchObject({
      step: "reply",
      text: "One moment",
    });
    pending.resolve();
    listening.close(driver, { run: opened.run, end: "done" });
    await vi.advanceTimersByTimeAsync(0);
    expect(spokenLate[0]).toMatchObject({ text: "Done" });
  });

  it("hands off buffered reply audio on time after a slow speech service lookup", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const rest = deferredResult<void>();
    const synthesize = vi
      .spyOn(wyoming, "synthesize")
      .mockImplementation(async function* () {
        yield { rate: 22_050, samples: new Int16Array(4_096) };
        await rest.promise;
        yield { rate: 22_050, samples: new Int16Array(4_096) };
      });
    const announcements = createAnnouncements({
      host: "127.0.0.1",
      port: 0,
      log: () => {},
    });
    announcements.port = () => 4180;
    const speech = createSpeech({
      announcements,
      manager: {
        async serviceUrl() {
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
          return "tcp://127.0.0.1:1";
        },
        hostStatus: async () => ({
          network: { address: "127.0.0.1", cidr: "127.0.0.1/32" },
        }),
        wantServiceForCore: async () => {},
        releaseServiceForCore: async () => {},
      },
      devices: { list: () => [], announce: async () => {} },
      areaOn: () => false,
      publishedPort: 4180,
      log: () => {},
    });
    speech.start();
    const { wake, asked, listening, steps } = setup({
      speech: {
        reply: speech.reply,
        replyChime: speech.replyChime,
        speak: speech.speak,
        playError: speech.playError,
      },
    });
    try {
      const opened = await wake();
      if (!opened.accepted) throw new Error(opened.refusal);
      await vi.advanceTimersByTimeAsync(4_200);
      expect(kinds(steps(opened.run))).toEqual(["stopped", "heard"]);
      asked[0]!.answer.resolve({ text: "The Office lights are off." });
      await vi.advanceTimersByTimeAsync(549);
      expect(synthesize).toHaveBeenCalledWith(
        expect.objectContaining({ text: "The Office lights are off." }),
      );
      expect(kinds(steps(opened.run))).toEqual(["stopped", "heard"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(steps(opened.run).at(-1)).toMatchObject({
        step: "reply",
        text: "The Office lights are off.",
      });
    } finally {
      listening.stop();
      listening.clearFinished();
      speech.stop();
      rest.resolve();
      await announcements.stop();
      synthesize.mockRestore();
    }
  });

  it.each([false, true])(
    "records a late reply that never dispatched as failed (taken over: %s)",
    async (takeover) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      const dispatch = deferredResult<void>();
      const beforeDispatch = vi.fn(async () => {
        await dispatch.promise;
        if (!takeover) throw new Error("The speaker didn't take the reply");
      });
      const { wake, asked, listening, recorded, spokenLate } = setup({
        beforeDispatch,
      });
      const opened = await wake();
      if (!opened.accepted) throw new Error(opened.refusal);
      await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
      listening.close(driver, { run: opened.run, end: "played" });
      asked[0]!.answer.resolve({ text: "Done" });
      await vi.advanceTimersByTimeAsync(0);
      expect(beforeDispatch).toHaveBeenCalledOnce();
      if (takeover) await wake();
      dispatch.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(spokenLate).toEqual([]);
      expect(requestLines(recorded)).toMatchObject([
        { outcome: "failed", reason: takeover ? "turn_ended" : "unavailable" },
      ]);
    },
  );

  it("drops the answer after one moment once the speaker is asked again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { wake, asked, listening, until, spokenLate, steps } = setup();
    const first = await wake();
    if (!first.accepted) throw new Error(first.refusal);
    await until(() => asked.length === 1);
    await vi.advanceTimersByTimeAsync(oneMomentAfterMs);
    await until(() => kinds(steps(first.run)).includes("reply"));
    listening.close(driver, { run: first.run, end: "played" });

    await wake();
    await until(() => asked.length === 2);
    asked[0]!.answer.resolve({ text: "Too late" });
    await vi.advanceTimersByTimeAsync(10);
    expect(spokenLate).toEqual([]);
  });
});
