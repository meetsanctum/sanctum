import { listenRate, type SpeechLanguage } from "@meetsanctum/app-sdk";

import { ManagerRefusal, type ManagerClient } from "../manager.js";
import type { Transcriber } from "./spoken.js";
import { openSpeechConnection, type SpeechTranscript } from "./words.js";
import { SpeechError } from "./wyoming.js";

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
/** How long it waits before asking again when the host had no room. */
const retryAfterMs = 60_000;

type Manager = Pick<
  ManagerClient,
  "serviceConnection" | "wantServiceForCore" | "releaseServiceForCore"
>;

function endpointOf(url: string) {
  const parsed = URL.parse(url);
  const port = Number(parsed?.port);
  if (parsed?.protocol !== "tcp:" || !parsed.hostname || !port) return null;
  return { host: parsed.hostname, port };
}

/**
 * Hears sound that has already come: sends it all, then `audio-stop`, and
 * returns the words, empty when it made none out.
 */
export async function transcribeRecorded(options: {
  host: string;
  port: number;
  language: SpeechLanguage;
  sound: readonly Buffer[];
  signal: AbortSignal;
}): Promise<string> {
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
}) {
  const { manager, log } = options;
  let running = false;
  let desired: boolean | null = null;
  let changing: AbortController | null = null;
  let retry: NodeJS.Timeout | undefined;
  let refusedFor = false;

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
          if (refusedFor) {
            log("speech: open speech recognition starts, with room for it now");
          }
          refusedFor = false;
        } else {
          await manager.releaseServiceForCore(openSpeechService, {
            signal: change.signal,
          });
        }
      } catch (error) {
        if (!change.signal.aborted) {
          const noRoom =
            error instanceof ManagerRefusal && error.status === 409;
          // Logged once while the host has no room, not every minute.
          if (!noRoom || !refusedFor) {
            log(
              `speech: open speech recognition couldn't ${want ? "start" : "stop"} (${error instanceof Error ? error.message : String(error)})`,
            );
          }
          if (want && noRoom) {
            refusedFor = true;
            retry = setTimeout(() => void apply(), retryAfterMs).unref();
          }
        }
      } finally {
        changing = null;
      }
      if (!change.signal.aborted) return;
    }
  }

  function want(next: boolean) {
    if (!running || next === desired) return;
    desired = next;
    refusedFor = false;
    clearTimeout(retry);
    if (changing) changing.abort();
    else void apply();
  }

  const openSpeech = {
    start() {
      running = true;
    },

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
      const found = await manager
        .serviceConnection(openSpeechService, run.signal)
        .catch(() => null);
      const at = found?.url ? endpointOf(found.url) : null;
      run.signal.throwIfAborted();
      if (!at) return null;
      return transcribeRecorded({ ...at, ...run });
    },

    stop() {
      running = false;
      desired = null;
      refusedFor = false;
      clearTimeout(retry);
      changing?.abort();
    },
  };
  return openSpeech;
}

export type OpenSpeech = ReturnType<typeof createOpenSpeech>;

// The run's sound as it goes to Speech-to-Phrase, each chunk kept.
async function* keeping(sound: AsyncIterable<Buffer>, kept: Buffer[]) {
  for await (const chunk of sound) {
    kept.push(chunk);
    yield chunk;
  }
}

/**
 * Speech-to-Phrase first, then Parakeet for speech it heard but doesn't
 * know. Nobody speaking stays null, and speech neither makes out stays
 * Speech-to-Phrase's empty transcript.
 */
export function withOpenSpeech(
  known: Transcriber,
  open: Pick<OpenSpeech, "hear">,
  log: (message: string) => void,
): Transcriber {
  return async (run) => {
    const kept: Buffer[] = [];
    const heard = await known({ ...run, sound: keeping(run.sound, kept) });
    const transcript: SpeechTranscript | null =
      typeof heard === "string" ? { text: heard } : heard;
    if (!transcript || transcript.text.trim() !== "") return heard;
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
