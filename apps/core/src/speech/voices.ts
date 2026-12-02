import { languages, type SpeechLanguage } from "@meetsanctum/app-sdk";

import { SpeechServiceError, synthesize, type SpeechAudio } from "./wyoming.js";

// The voice Sanctum speaks in, loaded as Piper starts, and the phrases said
// the same each time, such as "One moment", kept in it once Piper has said
// them, so a reply that's always the same needs no wait for Piper.

export type KeptPhrase = { language: SpeechLanguage; text: string };
type PiperEndpoint = { host: string; port: number };

type Warmup = {
  controller: AbortController;
  loadedLanguage: SpeechLanguage | null;
  warming: boolean;
  retry: { language: SpeechLanguage; controller: AbortController } | null;
  keeping: boolean;
  keepRequested: boolean;
};

// What a voice says to load: Piper answers punctuation alone with no sound.
const warmupText = "OK";
/**
 * How long to look for the service while it starts, waiting twice as long
 * after each try that fails, up to two minutes; and how many times Piper may
 * refuse the word before the voice is given up on.
 */
const startingForMs = 15 * 60_000;
const firstRetryMs = 5_000;
const longestRetryMs = 2 * 60_000;
const maxRefusals = 3;

// Waits `ms`, or less once `signal` aborts, without holding the process open.
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createVoices(options: {
  // Where Piper listens, looked up each time, as the manager may move it.
  endpoint(): Promise<PiperEndpoint | null>;
  // The language Sanctum speaks in now, the one hearing hears in: replies
  // are said in it. Piper holds one voice at a time and takes seconds to
  // load another, so only this one is loaded and has phrases kept.
  language(): SpeechLanguage;
  keptPhrases(): readonly KeptPhrase[];
  // How long Piper may stay quiet: a voice's first use downloads it.
  idleMs: number;
  log(message: string): void;
  now(): number;
}) {
  const { now } = options;
  let warming: Warmup | null = null;
  const keptSpeech = new Map<string, SpeechAudio[]>();
  const keyOf = (language: SpeechLanguage, text: string) =>
    `${language}\n${text}`;
  const isKept = (key: string) =>
    options
      .keptPhrases()
      .some(({ language, text }) => keyOf(language, text) === key);

  // Once the service runs, the voice Sanctum speaks in says a word, so its
  // download and load happen now rather than in someone's first reply. A
  // service the manager has only just started has an address before it
  // listens, and fetches its own default voice first, so a voice that
  // fails is tried again, less often each time, until the service has had
  // its time to start; one Piper refuses outright is given up on sooner. A
  // pass that finds the language changed loads the new voice too.
  async function warmLanguage(warmup: Warmup, language: SpeechLanguage) {
    const { signal } = warmup.controller;
    const until = now() + startingForMs;
    let wait = firstRetryMs;
    let refusals = 0;
    let failure: unknown;
    const stillWanted = () =>
      !signal.aborted && options.language() === language;
    while (stillWanted()) {
      if (warmup.loadedLanguage === language) {
        await keepMissing(warmup);
        return;
      }
      const at = await options.endpoint();
      if (!stillWanted()) return;
      if (at) {
        try {
          // Only the voice's loading counts, not what it says.
          const spoken = say(at, warmupText, language, signal, 120_000);
          while (!(await spoken.next()).done);
          continue;
        } catch (error) {
          if (!stillWanted()) return;
          failure = error;
          // Piper answered: the service runs, and refused to say it.
          if (error instanceof SpeechServiceError) {
            refusals += 1;
            options.log(
              `Speech couldn't load its ${language} voice: ${error.message}`,
            );
            if (refusals >= maxRefusals) return;
          }
        }
      }
      if (!stillWanted() || now() + wait > until) break;
      const controller = new AbortController();
      warmup.retry = { language, controller };
      await pause(wait, AbortSignal.any([signal, controller.signal]));
      warmup.retry = null;
      wait = Math.min(wait * 2, longestRetryMs);
    }
    if (!stillWanted() || warmup.loadedLanguage === language) return;
    options.log(
      failure === undefined
        ? `Speech couldn't load its ${language} voice: the service didn't start`
        : `Speech couldn't load its ${language} voice: ${failure instanceof Error ? failure.message : String(failure)}`,
    );
  }

  async function warm(warmup: Warmup) {
    const { signal } = warmup.controller;
    if (warmup.warming) return;
    warmup.warming = true;
    try {
      while (!signal.aborted) {
        // Only the language Sanctum speaks in now. Piper holds one voice at
        // a time and takes 4-5 s on a Pi to switch to another, so warming a
        // second language would unload this one, and every reply would wait
        // for its voice to load again.
        const language = options.language();
        await warmLanguage(warmup, language);
        if (options.language() === language) return;
      }
    } finally {
      warmup.warming = false;
    }
  }

  // Both a newly loaded voice and an app change can bring phrases to keep.
  // Let the current pass finish before looking again so a phrase in flight
  // is only asked for once.
  async function keepMissing(warmup: Warmup) {
    const { signal } = warmup.controller;
    if (signal.aborted || warmup.loadedLanguage === null) return;
    warmup.keepRequested = true;
    if (warmup.keeping) return;
    warmup.keeping = true;
    try {
      do {
        warmup.keepRequested = false;
        let at: PiperEndpoint | null = null;
        for (const { language, text } of options.keptPhrases()) {
          if (signal.aborted) return;
          // Another language's voice would unload the home's.
          if (language !== options.language()) continue;
          if (language !== warmup.loadedLanguage) continue;
          const key = keyOf(language, text);
          if (keptSpeech.has(key)) continue;
          at ??= await options.endpoint();
          if (signal.aborted) return;
          if (!at) break;
          if (
            language !== options.language() ||
            language !== warmup.loadedLanguage ||
            !isKept(key)
          )
            continue;
          try {
            const saying = said(at, text, language, signal);
            while (!(await saying.next()).done);
          } catch (error) {
            if (signal.aborted) return;
            options.log(
              `Speech couldn't keep a phrase ready: ${String(error)}`,
            );
          }
        }
      } while (!signal.aborted && warmup.keepRequested);
    } finally {
      warmup.keeping = false;
    }
  }

  // What Piper says for `text`, passed straight on. Piper has loaded the
  // voice once it has sent audio, and the next ask comes only after that,
  // so marking the voice there adds no step between Piper and
  // the announcement, whose timing decides whether a failed one is sent.
  // The language Sanctum speaks in then brings its phrases to keep.
  function say(
    at: PiperEndpoint,
    text: string,
    language: SpeechLanguage,
    signal: AbortSignal,
    idleMs: number,
  ): AsyncIterableIterator<SpeechAudio> {
    const warmup = warming;
    const spoken = synthesize({
      ...at,
      text,
      voice: languages[language].voice,
      idleMs,
      signal,
    });
    let heard = false;
    const loaded = () => {
      if (heard) return;
      heard = true;
      if (!warmup || warmup.controller.signal.aborted) return;
      if (warmup.loadedLanguage === language) return;
      warmup.loadedLanguage = language;
      if (options.language() === language) requestKeptPhrases(warmup);
      // Another language's words unloaded the voice Sanctum speaks in:
      // load it again before the next reply needs it.
      else warmInBackground(warmup);
    };
    let asked = 0;
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: () => {
        if (asked++ > 0) loaded();
        return spoken.next();
      },
      return: (value?: unknown) =>
        spoken.return?.(value) ??
        Promise.resolve({ done: true as const, value: undefined }),
      throw: (error?: unknown) =>
        spoken.throw?.(error) ?? Promise.reject(error),
    };
  }

  function requestKeptPhrases(warmup: Warmup) {
    const { signal } = warmup.controller;
    void keepMissing(warmup).catch((error: unknown) => {
      if (!signal.aborted)
        options.log(`Speech couldn't keep a phrase ready: ${String(error)}`);
    });
  }

  // What Piper says for `text`, or what it said before for a phrase kept
  // ready, such as "One moment", so a reply that's always the same needs no
  // wait for Piper.
  function said(
    at: PiperEndpoint,
    text: string,
    language: SpeechLanguage,
    signal: AbortSignal,
  ): AsyncIterableIterator<SpeechAudio> {
    const key = keyOf(language, text);
    if (!isKept(key)) return say(at, text, language, signal, options.idleMs);
    return (async function* () {
      const ready = keptSpeech.get(key);
      if (ready) {
        yield* ready;
        return;
      }
      const chunks: SpeechAudio[] = [];
      for await (const audio of say(
        at,
        text,
        language,
        signal,
        options.idleMs,
      )) {
        chunks.push(audio);
        yield audio;
      }
      if (!signal.aborted && chunks.length > 0 && isKept(key)) {
        keptSpeech.set(key, chunks);
      }
    })();
  }

  function warmInBackground(warmup: Warmup) {
    void warm(warmup).catch((error: unknown) => {
      if (!warmup.controller.signal.aborted)
        options.log(`Speech warmup failed: ${String(error)}`);
    });
  }

  return {
    said,

    // Piper runs: the home's voice loads and says the phrases.
    start() {
      warming?.controller.abort();
      warming = {
        controller: new AbortController(),
        loadedLanguage: null,
        warming: false,
        retry: null,
        keeping: false,
        keepRequested: false,
      };
      warmInBackground(warming);
    },

    // Piper is released or speech stops.
    stop() {
      warming?.controller.abort();
      warming = null;
    },

    languageChanged() {
      const warmup = warming;
      if (!warmup) return;
      if (warmup.retry && warmup.retry.language !== options.language())
        warmup.retry.controller.abort();
      warmInBackground(warmup);
    },

    keptPhrasesChanged() {
      const keys = new Set(
        options
          .keptPhrases()
          .map(({ language, text }) => keyOf(language, text)),
      );
      for (const key of keptSpeech.keys()) {
        if (!keys.has(key)) keptSpeech.delete(key);
      }
      if (warming) requestKeptPhrases(warming);
    },
  };
}
