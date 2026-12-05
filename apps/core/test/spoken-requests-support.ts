import type {
  ListenStep,
  RequestEnd,
  RequestReply,
  SpeechLanguage,
} from "@meetsanctum/app-sdk";
import { expect, vi } from "vitest";

import type { NewActivityEntry } from "../src/activity/activity.js";
import { ActionCallError } from "../src/app-host/errors.js";
import { createListening, type HeardRun } from "../src/speech/listening.js";
import type { Speech } from "../src/speech/speech.js";
import {
  createSpokenRequests,
  type Speaker,
  type Transcriber,
} from "../src/speech/spoken.js";
import { deferredResult } from "./support.js";

// A smart speaker's requests with a fake Assistant and fake speech: a test
// wakes a speaker, answers what it asked, and reads the run's steps as its
// driver does. The fake Assistant's requests tell the speaker their events
// as the core's do: acting when a test says so, the reply, and how it ended,
// once its turn is over.

export const driver = "sanctum.example";
const chunk = Buffer.alloc(3_200).toString("base64");

type Asked = Parameters<
  Parameters<typeof createSpokenRequests>[0]["requests"]["start"]
>[0];

// How a request the fake Assistant failed ends, as the core says it.
function endOf(error: unknown): RequestEnd {
  if (error instanceof ActionCallError) {
    if (error.code === "unavailable" || error.code === "limited") {
      return error.code;
    }
  }
  return "failed";
}

export function setup(
  options: {
    answers?: boolean;
    heard?: Awaited<ReturnType<Transcriber>>;
    transcript?: Promise<string | null>;
    turnFinished?: Promise<void>;
    prepare?: (text: string, signal?: AbortSignal) => Promise<void>;
    speech?: Pick<Speech, "reply" | "replyChime" | "speak" | "playError">;
    // Whether the speaker can play the success chime as the Assistant acts.
    chime?: boolean;
    prepareChime?: (signal?: AbortSignal) => Promise<void>;
    beforeDispatch?: () => Promise<void>;
    speakers?: Record<string, Speaker>;
    notUnderstood?: string;
    // Before the error chime is told to the speaker.
    beforeErrorChime?: () => Promise<void>;
    speakerConversation?: Parameters<
      typeof createSpokenRequests
    >[0]["requests"]["speakerConversation"];
    // The core's own requests in place of the fake Assistant's.
    requests?: Parameters<typeof createSpokenRequests>[0]["requests"];
    // The home's language.
    language?: SpeechLanguage;
  } = {},
) {
  const recorded: NewActivityEntry[] = [];
  const asked: {
    request: Asked;
    answer: ReturnType<typeof deferredResult<RequestReply | null>>;
    fail: (error: unknown) => void;
    // Its first change goes to a device.
    act: () => void;
  }[] = [];
  const spokenLate: unknown[] = [];
  const replied: { text: string; confirmation?: boolean; problem?: boolean }[] =
    [];
  // The success chimes played as runs' replies, by speaker.
  const chimes: string[] = [];
  const errorChimes: string[] = [];
  const playError = vi.fn(
    async ({
      device,
      beforeTelling,
      signal,
    }: {
      device: string;
      beforeTelling: () => void;
      signal: AbortSignal;
    }) => {
      await options.beforeErrorChime?.();
      signal.throwIfAborted();
      beforeTelling();
      errorChimes.push(device);
    },
  );
  const playback: ((finished: boolean) => void)[] = [];
  const forgotten: string[] = [];
  let answers = options.answers ?? true;
  let room = true;
  let drives = true;
  const speakers: Record<string, Speaker> = options.speakers ?? {
    "device:speaker": {
      name: "Office Speaker",
      capability: "audio",
      room: { id: "office", name: "Office" },
    },
    "device:kitchen": {
      name: "Kitchen Speaker",
      room: null,
      capability: "audio",
    },
  };
  // Whether each run's words may answer the model, as the transcriber got it.
  const followingModel: boolean[] = [];
  const spoken = createSpokenRequests({
    // Listens to a chunk of sound, then has heard what the test says.
    transcriber: () => async (run) => {
      followingModel.push(run.followsModel === true);
      for await (const _chunk of run.sound) {
        run.stopListening();
      }
      if (options.transcript) return options.transcript;
      return options.heard === undefined
        ? "turn off the lights"
        : options.heard;
    },
    language: () => options.language ?? "en",
    notUnderstood: () => options.notUnderstood ?? null,
    speaker: (device) => speakers[device] ?? null,
    drives: (by, device) => drives && by === driver && device in speakers,
    requests: options.requests ?? {
      answers: () => answers,
      hasRoom: () => room,
      speakerConversation: (key, heardAt) =>
        options.speakerConversation?.(key, heardAt) ?? {
          thread: key,
          followsModel: false,
        },
      start(request) {
        const watch = request.watch ?? (() => {});
        let over = false;
        const end = (why: RequestEnd) => {
          if (over) return;
          over = true;
          watch({ kind: "ended", why });
        };
        const answer = deferredResult<RequestReply | null>();
        let fail!: (error: unknown) => void;
        const failed = new Promise<never>((_, reject) => (fail = reject));
        void answer.promise.then(async (reply) => {
          if (over) return;
          if (reply) watch({ kind: "reply", reply });
          await options.turnFinished;
          end("done");
        });
        failed.catch((error: unknown) => end(endOf(error)));
        asked.push({
          request,
          answer,
          fail,
          act: () => {
            if (!over) watch({ kind: "acting" });
          },
        });
        return { reply: Promise.race([answer.promise, failed]) };
      },
      forget: (key) => void forgotten.push(key),
    },
    speech: () =>
      options.speech ?? {
        reply: async ({ text, confirmation, problem, signal, onPlayback }) => {
          replied.push({
            text,
            ...(confirmation ? { confirmation } : {}),
            ...(problem ? { problem } : {}),
          });
          await options.prepare?.(text, signal);
          signal?.throwIfAborted();
          if (onPlayback) playback.push(onPlayback);
          return `http://192.168.1.2:4180/a/${encodeURIComponent(text)}.flac`;
        },
        replyChime: async ({ device, signal, onPlayback }) => {
          if (options.chime === false) throw new Error("No success chime");
          await options.prepareChime?.(signal);
          signal?.throwIfAborted();
          chimes.push(device);
          if (onPlayback) playback.push(onPlayback);
          return "http://192.168.1.2:4180/a/success.flac";
        },
        speak: async (input) => {
          await options.beforeDispatch?.();
          input.beforeTelling();
          spokenLate.push(input);
        },
        playError,
      },
    record: (entry) => void recorded.push(entry),
    log: () => {},
  });
  const runs = new Map<string, HeardRun>();
  const handled = new Map<string, Promise<void>>();
  const listening = createListening({
    idFor: (by, key) => (by === driver ? `device:${key}` : null),
    listens: () => true,
    hearer(device) {
      const hear = spoken.hearer(device);
      if (typeof hear !== "function") return hear;
      return (run) => {
        runs.set(run.id, run);
        const finished = Promise.resolve(hear(run));
        handled.set(run.id, finished);
        return finished;
      };
    },
    refused: spoken.refused,
    log: () => {},
  });

  // Reads a run's steps as its driver does, until it's done.
  const read = new Map<string, ListenStep[]>();
  function follow(run: string) {
    const steps: ListenStep[] = [];
    read.set(run, steps);
    void (async () => {
      while (steps.at(-1)?.step !== "done") {
        steps.push(
          ...(await listening.read(driver, { run, after: steps.length })),
        );
      }
    })();
  }

  async function wake(key = "speaker") {
    const opened = listening.open(driver, { key, wakeWord: "Okay Nabu" });
    if (!opened.accepted) return opened;
    follow(opened.run);
    listening.send(driver, { run: opened.run, audio: chunk });
    return opened;
  }

  const steps = (run: string) => read.get(run) ?? [];

  return {
    spoken,
    listening,
    recorded,
    asked,
    followingModel,
    spokenLate,
    replied,
    chimes,
    errorChimes,
    playError,
    playback,
    forgotten,
    runs,
    handled,
    wake,
    steps,
    until: (check: () => boolean) =>
      vi.waitFor(() => expect(check()).toBe(true)),
    acknowledge: (run: string) => listening.close(driver, { run, end: "done" }),
    turnOff: () => (answers = false),
    full: () => (room = false),
    driverGone: () => (drives = false),
  };
}

export const kinds = (steps: ListenStep[]) => steps.map((step) => step.step);
export const requestLines = (recorded: NewActivityEntry[]) =>
  recorded.filter((entry) => entry.action === "device.request");
