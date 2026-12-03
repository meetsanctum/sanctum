import { setTimeout as delay } from "node:timers/promises";

import {
  listenRate,
  maxListenChunkBytes,
  type SpeechLanguage,
} from "@meetsanctum/app-sdk";

import { ManagerRefusal, type ManagerClient } from "../manager.js";
import type { TranscriptTranscriber } from "./spoken.js";
import { openSpeechConnection, type SpeechEndpoint } from "./words.js";
import { SpeechError, wyomingEndpoint } from "./wyoming.js";

// Open speech: what someone says to a smart speaker that Speech-to-Phrase
// doesn't know. Speech-to-Phrase hears every run first, as it answers known
// commands fastest. When it hears speech but no sentence it knows, the core
// hands the same sound to Parakeet, which the manager runs on the host, so
// nobody says it again. The sound is kept in memory for the run alone, up
// to the run's limit, and goes with it.
//
// The core wants Parakeet once Speech-to-Phrase has learned the home's
// sentences, so known commands get the host's memory first, and releases it
// when speech recognition stops. A host without room for it hears known
// commands as before.

/** The service the manager runs for it. */
export const openSpeechService = "parakeet";

/** How long it may take once it has the sound. */
const answerMs = 15_000;
/** How often it checks for an endpoint after the manager accepts the service. */
const readyCheckMs = 2_000;
/** How long it waits before asking again after a temporary refusal. */
const retryAfterMs = 60_000;

type Manager = Pick<
  ManagerClient,
  "serviceConnection" | "wantServiceForCore" | "releaseServiceForCore"
>;

/**
 * Hears sound that has already come: sends it all, then `audio-stop`, and
 * returns the words, empty when it made none out.
 */
export async function transcribeRecorded(
  options: SpeechEndpoint & {
    language: SpeechLanguage;
    sound: readonly Buffer[];
    signal: AbortSignal;
  },
): Promise<string> {
  const connection = openSpeechConnection(options, options.signal);
  const format = { rate: listenRate, width: 2, channels: 1 };
  try {
    await connection.connected;
    options.signal.throwIfAborted();
    connection.send("transcribe", { language: options.language });
    connection.send("audio-start", format);
    for (const chunk of options.sound) {
      connection.send("audio-chunk", format, chunk);
    }
    connection.send("audio-stop");
    const answerBy = performance.now() + answerMs;
    for (;;) {
      const left = answerBy - performance.now();
      const event = left > 0 ? await connection.next(left) : null;
      if (!event) {
        throw new SpeechError("Open speech recognition didn't answer in time");
      }
      if (event.type === "transcript") {
        return typeof event.data.text === "string"
          ? event.data.text.trim()
          : "";
      }
    }
  } finally {
    connection.close();
  }
}

export function createOpenSpeech(options: {
  manager: Manager;
  log: (message: string) => void;
  // Whether it hears changed.
  onChange?: () => void;
}) {
  const { manager, log } = options;
  let running = false;
  let hears = false;
  function setHears(next: boolean) {
    if (hears === next) return;
    hears = next;
    options.onChange?.();
  }
  let desired: boolean | null = null;
  let changing: AbortController | null = null;
  let applying = Promise.resolve();
  let retry: NodeJS.Timeout | undefined;
  let retryStatus: number | undefined;

  // The manager accepts the service before its image and model are ready.
  async function waitUntilReady(signal: AbortSignal) {
    while (!signal.aborted && !hears) {
      const found = await manager
        .serviceConnection(openSpeechService, signal)
        .catch(() => null);
      signal.throwIfAborted();
      if (found?.url && wyomingEndpoint(found.url)) {
        setHears(true);
        return;
      }
      await delay(readyCheckMs, undefined, { signal, ref: false });
    }
  }

  // One manager write at a time; the newest want wins.
  async function apply() {
    while (running && desired !== null) {
      const want: boolean = desired;
      const change = new AbortController();
      changing = change;
      try {
        if (want) {
          await manager.wantServiceForCore(openSpeechService, {
            signal: change.signal,
          });
          if (retryStatus === 409) {
            log("speech: open speech recognition starts, with room for it now");
          }
          retryStatus = undefined;
          await waitUntilReady(change.signal);
        } else {
          await manager.releaseServiceForCore(openSpeechService, {
            signal: change.signal,
          });
        }
      } catch (error) {
        if (!change.signal.aborted) {
          const status = error instanceof ManagerRefusal ? error.status : 0;
          // The core can start before its manager has been upgraded.
          if (!want && status === 404) return;
          const willRetry = want && (status === 409 || status === 404);
          if (!willRetry || retryStatus !== status) {
            log(
              `speech: open speech recognition couldn't ${want ? "start" : "stop"} (${error instanceof Error ? error.message : String(error)})`,
            );
          }
          if (willRetry) {
            retryStatus = status;
            retry = setTimeout(applyChanges, retryAfterMs).unref();
          }
        }
      } finally {
        changing = null;
      }
      if (!change.signal.aborted) return;
    }
  }

  function applyChanges() {
    applying = apply();
  }

  function want(next: boolean) {
    if (!running || next === desired) return;
    desired = next;
    if (!next) setHears(false);
    retryStatus = undefined;
    clearTimeout(retry);
    if (changing) changing.abort();
    else applyChanges();
  }

  const openSpeech = {
    start() {
      running = true;
    },

    /** Whether it hears what speech recognition doesn't know now. */
    hears: () => hears,

    /**
     * Follows speech recognition: wanted once it hears with a lesson,
     * released when it is no longer wanted.
     */
    follow(recognition: { wanted: boolean; hears: boolean }) {
      if (!recognition.wanted) want(false);
      else if (recognition.hears) want(true);
    },

    /** Hears kept sound, or null while it isn't running. */
    async hear(run: {
      sound: readonly Buffer[];
      language: SpeechLanguage;
      signal: AbortSignal;
    }): Promise<string | null> {
      if (desired !== true) return null;
      const found = await manager.serviceConnection(
        openSpeechService,
        run.signal,
      );
      run.signal.throwIfAborted();
      if (desired !== true) return null;
      const at = found?.url ? wyomingEndpoint(found.url) : null;
      setHears(at !== null);
      if (!found?.url) return null;
      if (!at)
        throw new SpeechError("Open speech recognition has an invalid address");
      return transcribeRecorded({ ...at, ...run });
    },

    stop() {
      running = false;
      desired = null;
      hears = false;
      retryStatus = undefined;
      clearTimeout(retry);
      changing?.abort();
      return applying;
    },
  };
  return openSpeech;
}

export type OpenSpeech = ReturnType<typeof createOpenSpeech>;

// Keep the recording in blocks of bounded size regardless of how the
// speaker splits it. Speech-to-Phrase still gets each chunk as it arrives.
async function* keeping(sound: AsyncIterable<Buffer>, kept: Buffer[]) {
  let block: Buffer | undefined;
  let used = 0;
  try {
    for await (const chunk of sound) {
      let offset = 0;
      while (offset < chunk.length) {
        block ??= Buffer.allocUnsafe(maxListenChunkBytes);
        const copied = chunk.copy(block, used, offset);
        offset += copied;
        used += copied;
        if (used === block.length) {
          kept.push(block);
          block = undefined;
          used = 0;
        }
      }
      yield chunk;
    }
  } finally {
    if (block) kept.push(block.subarray(0, used));
  }
}

/**
 * Speech-to-Phrase first, then Parakeet for speech it heard but doesn't
 * know. Nobody speaking stays null, and speech neither makes out stays
 * Speech-to-Phrase's empty transcript.
 */
export function withOpenSpeech(
  known: TranscriptTranscriber,
  open: Pick<OpenSpeech, "hear">,
  log: (message: string) => void,
): TranscriptTranscriber {
  return async (run) => {
    const kept: Buffer[] = [];
    const transcript = await known({ ...run, sound: keeping(run.sound, kept) });
    if (!transcript || transcript.text.trim() !== "") return transcript;
    const language = transcript.language ?? run.language;
    try {
      const text = await open.hear({
        sound: kept,
        language,
        signal: run.signal,
      });
      if (text) return { text, language };
    } catch (error) {
      if (!run.signal.aborted) {
        log(
          `speech: open speech recognition failed (${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
    return transcript;
  };
}
