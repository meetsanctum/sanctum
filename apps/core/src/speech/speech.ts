import {
  languages,
  speechLanguages,
  type Actor,
  type DeviceInfo,
  type SpeechLanguage,
} from "@meetsanctum/app-sdk";

import { TimedOut, withTimeout } from "../app-host/errors.js";
import { announcementCapability } from "../devices/announce.js";
import type { DeviceChange } from "../devices/devices.js";
import { speakerNetwork, type Announcements } from "./announcements.js";
import { listeningRunMs } from "./listening.js";
import { synthesize, type SpeechAudio } from "./wyoming.js";

// What Sanctum says out loud, in each language's one voice from the catalog
// (app-sdk's languages.ts). Piper,
// a service the manager runs, turns the words into speech; the core encodes
// it and serves it to the smart speaker that plays it (announcements.ts).
// Piper runs when the home can use announcements or spoken replies.

type KeptPhrase = { language: SpeechLanguage; text: string };
type PiperEndpoint = NonNullable<ReturnType<typeof endpointOf>>;

type Warmup = {
  controller: AbortController;
  readyVoices: Set<SpeechLanguage>;
  keeping: boolean;
  keepRequested: boolean;
};
type ReplyWords = {
  text: string;
  language: SpeechLanguage;
  chime?: readonly SpeechAudio[];
};
// A reply's chime, with the words said where it can't play, or its words.
type ReplySource =
  { sound: readonly SpeechAudio[]; words: ReplyWords } | { words: ReplyWords };

/** The service the manager runs for it. */
export const speechService = "piper";

/** How long Piper may stay quiet: a voice's first use downloads it. */
const speechIdleMs = 30_000;
/** Leave time to answer before the connector's 60-second request timeout. */
const dispatchWithinMs = 50_000;
/** Allow the driver to report that the reply played before ending the run. */
const replyPlaybackGraceMs = 5_000;
/** How often to look for the service while it starts, and for how long. */
const startingEveryMs = 10_000;
const startingForMs = 15 * 60_000;
/** How long the host's address on the home's network is taken as known. */
const addressKeptMs = 5 * 60_000;

export class SpeechUnavailable extends Error {}
/** AI agents may no longer speak on smart speakers. */
export class SpeechSwitchedOff extends Error {}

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

type Manager = {
  serviceUrl(service: string): Promise<string | null>;
  wantServiceForCore(
    service: string,
    options: { signal: AbortSignal },
  ): Promise<void>;
  releaseServiceForCore(
    service: string,
    options: { signal: AbortSignal },
  ): Promise<void>;
  hostStatus(): Promise<{
    network: { address: string | null; cidr?: string } | null;
  }>;
};

/** Where a Wyoming service listens, from its `tcp://host:port`. */
function endpointOf(url: string) {
  const parsed = URL.parse(url);
  if (!parsed) return null;
  const port = Number(parsed.port);
  if (parsed.protocol !== "tcp:" || !parsed.hostname || !port) return null;
  return { host: parsed.hostname, port };
}

export function createSpeech(options: {
  announcements: Announcements;
  manager: Manager;
  devices: {
    list(): DeviceInfo[];
    announce(
      device: string,
      url: string,
      actor: Actor,
      fetched?: true,
    ): Promise<void>;
  };
  // Whether AI agents may speak on smart speakers.
  areaOn: () => boolean;
  // Whether speech recognition is available for new requests.
  hears?: () => boolean;
  // The port speakers fetch announcements on, as the host publishes it.
  publishedPort: number;
  // The success chime a confirmation plays on a smart speaker, kept ready;
  // without one, a confirmation's words are said.
  chime?: readonly SpeechAudio[];
  // The error chime a smart speaker plays after a request of its failed,
  // and before a reply's words that report a problem.
  errorChime?: readonly SpeechAudio[];
  // Words said the same each time, such as "One moment": said as each voice
  // loads, and kept. A function's are read each time, as an app's change.
  keptPhrases?: readonly KeptPhrase[] | (() => readonly KeptPhrase[]);
  log: (message: string) => void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const announcers = new Set<string>();
  const listeners = new Set<string>();
  let replying = 0;
  let desired: boolean | null = null;
  let changing: AbortController | null = null;
  let warming: Warmup | null = null;
  let address: {
    value: NonNullable<ReturnType<typeof speakerNetwork>>;
    at: number;
  } | null = null;
  let running = false;
  // Phrases said the same each time, once Piper has said them.
  const keptPhrases = (): readonly KeptPhrase[] => {
    const phrases = options.keptPhrases ?? [];
    return typeof phrases === "function" ? phrases() : phrases;
  };
  const keptSpeech = new Map<string, SpeechAudio[]>();
  const keyOf = (language: SpeechLanguage, text: string) =>
    `${language}\n${text}`;
  const isKept = (key: string) =>
    keptPhrases().some(({ language, text }) => keyOf(language, text) === key);

  async function hostNetwork() {
    if (address && now() - address.at < addressKeptMs) return address.value;
    const status = await options.manager.hostStatus().catch(() => null);
    const network = status?.network;
    const value =
      network?.address && network.cidr
        ? speakerNetwork(network.address, network.cidr)
        : null;
    address = value ? { value, at: now() } : null;
    return value;
  }

  async function endpoint() {
    const url = await options.manager
      .serviceUrl(speechService)
      .catch(() => null);
    return url ? endpointOf(url) : null;
  }

  // Once the service runs, each voice is spoken once, so its download and
  // load happen now rather than in someone's first announcement. A service
  // the manager has only just started has an address before it listens,
  // and fetches its own default voice first, so a voice that fails is tried
  // again until the service has had its time to start.
  async function warm(warmup: Warmup) {
    const { signal } = warmup.controller;
    const until = now() + startingForMs;
    const failed = new Map<SpeechLanguage, unknown>(
      speechLanguages.map((language) => [language, undefined]),
    );
    while (!signal.aborted && now() < until) {
      const at = await endpoint();
      if (signal.aborted) return;
      if (at) {
        for (const language of failed.keys()) {
          if (signal.aborted) return;
          if (warmup.readyVoices.has(language)) {
            failed.delete(language);
            continue;
          }
          try {
            const spoken = synthesize({
              ...at,
              text: ".",
              voice: languages[language].voice,
              idleMs: 120_000,
              signal,
            });
            // Only the voice's loading counts, not what it says.
            while (!(await spoken.next()).done);
          } catch (error) {
            if (signal.aborted) return;
            failed.set(language, error);
            continue;
          }
          if (signal.aborted) return;
          failed.delete(language);
          warmup.readyVoices.add(language);
          await keepMissing(warmup);
        }
        if (failed.size === 0 || signal.aborted) return;
      }
      await pause(startingEveryMs, signal);
    }
    if (signal.aborted) return;
    for (const [language, error] of failed) {
      if (warmup.readyVoices.has(language)) continue;
      options.log(
        error === undefined
          ? `Speech couldn't load its ${language} voice: the service didn't start`
          : `Speech couldn't load its ${language} voice: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Both a newly loaded voice and an app change can bring phrases to keep.
  // Let the current pass finish before looking again so a phrase in flight
  // is only asked for once.
  async function keepMissing(warmup: Warmup) {
    const { signal } = warmup.controller;
    if (signal.aborted || warmup.readyVoices.size === 0) return;
    warmup.keepRequested = true;
    if (warmup.keeping) return;
    warmup.keeping = true;
    try {
      do {
        warmup.keepRequested = false;
        let at: PiperEndpoint | null = null;
        for (const { language, text } of keptPhrases()) {
          if (signal.aborted) return;
          if (!warmup.readyVoices.has(language)) continue;
          const key = keyOf(language, text);
          if (keptSpeech.has(key)) continue;
          at ??= await endpoint();
          if (signal.aborted) return;
          if (!at) break;
          if (!isKept(key)) continue;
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

  function requestKeptPhrases(warmup: Warmup) {
    const { signal } = warmup.controller;
    void keepMissing(warmup).catch((error: unknown) => {
      if (!signal.aborted)
        options.log(`Speech couldn't keep a phrase ready: ${String(error)}`);
    });
  }

  function stopWarmup() {
    warming?.controller.abort();
    warming = null;
  }

  // Only one manager write at a time. A setting change cancels retries
  // and applies the newest state after the previous attempt settles.
  async function applyServiceState() {
    while (running && desired !== null) {
      const want: boolean = desired;
      const change = new AbortController();
      changing = change;
      try {
        if (want) {
          await options.manager.wantServiceForCore(speechService, {
            signal: change.signal,
          });
        } else {
          await options.manager.releaseServiceForCore(speechService, {
            signal: change.signal,
          });
        }
        if (running && !change.signal.aborted && want) {
          const controller = new AbortController();
          warming = {
            controller,
            readyVoices: new Set(),
            keeping: false,
            keepRequested: false,
          };
          const { signal } = controller;
          void warm(warming).catch((error: unknown) => {
            if (!signal.aborted)
              options.log(`Speech warmup failed: ${String(error)}`);
          });
        }
      } catch (error) {
        if (!change.signal.aborted) {
          desired = null;
          options.log(
            `Speech couldn't ${want ? "start" : "stop"}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      } finally {
        changing = null;
      }
      if (!change.signal.aborted) return;
    }
  }

  function reconcile() {
    if (!running) return;
    const want =
      options.announcements.port() !== null &&
      ((options.areaOn() && announcers.size > 0) ||
        (options.hears?.() === true && listeners.size > 0) ||
        replying > 0);
    if (want === desired) return;
    desired = want;
    stopWarmup();
    if (changing) changing.abort();
    else void applyServiceState();
  }

  // An announcement for a speaker, once it's playable and its
  // turn has come and `tell` has handed its address on. It is withdrawn if
  // that fails or takes too long.
  async function prepare(
    input: {
      device: string;
      beforeTelling?: () => void;
      onSynthesisStarted?: () => void;
      signal?: AbortSignal;
    },
    source:
      | { sound: readonly SpeechAudio[] }
      | {
          text: string;
          language: SpeechLanguage;
          // A chime played right before the words.
          chime?: readonly SpeechAudio[];
        },
    how: {
      finishing: boolean;
      replaceable?: boolean;
      tell: (url: string) => Promise<void>;
      onFetched?: (url: string) => Promise<void>;
      playbackGraceMs?: number;
      dispatchWithinMs?: number;
      readyBy?: number;
    },
  ) {
    const dispatchBy = now() + (how.dispatchWithinMs ?? dispatchWithinMs);
    const waitExpired = () =>
      new SpeechUnavailable(
        "The speaker didn't take the announcement in time.",
      );
    const unavailable = () =>
      new SpeechUnavailable("Speech isn't running on Sanctum right now");
    input.signal?.throwIfAborted();
    if (!running || options.announcements.port() === null) throw unavailable();
    const recorded = "sound" in source;
    const [at, network] = await Promise.all([
      recorded ? null : endpoint(),
      hostNetwork(),
    ]);
    const listenerPort = options.announcements.port();
    const warmup = warming;
    let usedPiper = false;
    const audio = recorded
      ? () => played(source.sound)
      : at &&
        ((signal: AbortSignal) => {
          input.onSynthesisStarted?.();
          const words = said(at, source.text, source.language, signal, () => {
            usedPiper = true;
          });
          return source.chime ? chimed(source.chime, words) : words;
        });
    input.signal?.throwIfAborted();
    if (!running || listenerPort === null || !audio || !network) {
      throw unavailable();
    }
    if (now() >= dispatchBy) throw waitExpired();
    const announcement = options.announcements.create(
      input.device,
      network,
      options.publishedPort || listenerPort,
      audio,
      () => {
        // An unfetched URL can mean the host has moved to another address.
        if (address?.value === network) address = null;
      },
      how.onFetched,
      {
        finishing: how.finishing,
        playbackGraceMs: how.playbackGraceMs,
        replaceable: how.replaceable,
        readyWithinMs:
          how.readyBy === undefined
            ? undefined
            : Math.max(0, how.readyBy - now()),
      },
    );
    if (!recorded && warmup && !warmup.readyVoices.has(source.language)) {
      const { language } = source;
      // A reply can be the first to use a voice that was slow to load.
      void announcement.encoded.then((encoded) => {
        if (!encoded || !usedPiper || warming !== warmup) return;
        if (warmup.readyVoices.has(language)) return;
        warmup.readyVoices.add(language);
        requestKeptPhrases(warmup);
      });
    }
    const withdraw = () => announcement.withdraw();
    input.signal?.addEventListener("abort", withdraw, { once: true });
    void announcement.playback.then(() =>
      input.signal?.removeEventListener("abort", withdraw),
    );
    const tell = async () => {
      // The speaker needs a playable frame, and those ahead of it must have
      // finished, before the driver gets the address.
      const playable = (await announcement.ready) && (await announcement.turn);
      input.signal?.throwIfAborted();
      if (!how.finishing && !options.areaOn()) throw new SpeechSwitchedOff();
      if (playable) {
        if (now() >= dispatchBy) throw waitExpired();
        input.beforeTelling?.();
        const url = announcement.dispatchUrl();
        if (url) {
          await how.tell(url);
          return;
        }
      }
      throw running
        ? new SpeechUnavailable("The announcement audio couldn't be generated.")
        : unavailable();
    };
    try {
      await withTimeout(tell(), Math.max(0, dispatchBy - now()));
    } catch (error) {
      announcement.withdraw();
      throw error instanceof TimedOut ? waitExpired() : error;
    }
    return announcement;
  }

  // How an announcement reaches a speaker: its driver is told the address,
  // and told again once the speaker fetched it.
  function announcing(device: string, actor: Actor, finishing?: true) {
    return {
      finishing: finishing === true,
      // A finishing reply can queue behind an acknowledgement whose
      // listening run hasn't ended yet. Give it time for that run too.
      dispatchWithinMs: finishing
        ? listeningRunMs + dispatchWithinMs
        : dispatchWithinMs,
      onFetched: async (url: string) => {
        try {
          await options.devices.announce(device, url, actor, true);
        } catch (error) {
          options.log(
            `Speech couldn't confirm the speaker's fetch: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
      tell: (url: string) => options.devices.announce(device, url, actor),
    };
  }

  async function* played(sound: readonly SpeechAudio[]) {
    yield* sound;
  }

  // A chime, then words. An announcement has one sample rate, so the chime
  // plays only where the words' voice has its rate, once their first sound
  // is there; a phrase kept ready has it at once.
  async function* chimed(
    chime: readonly SpeechAudio[],
    words: AsyncIterator<SpeechAudio>,
  ) {
    const first = await words.next();
    if (first.done) {
      yield* chime;
      return;
    }
    if (chime.every(({ rate }) => rate === first.value.rate)) yield* chime;
    yield first.value;
    for (;;) {
      const next = await words.next();
      if (next.done) return;
      yield next.value;
    }
  }

  // What a request's reply plays: the success chime for words that only
  // confirm, the error chime alone for a confirmation of a problem, the
  // error chime before the words of a problem, or else the words. Where a
  // chime alone can't be played, the words are said.
  function replySource(input: {
    text: string;
    language: SpeechLanguage;
    confirmation?: boolean;
    problem?: boolean;
  }): ReplySource {
    const words = { text: input.text, language: input.language };
    const chime = input.problem ? options.errorChime : options.chime;
    if (input.confirmation && chime) return { sound: chime, words };
    if (input.problem && chime) return { words: { ...words, chime } };
    return { words };
  }

  async function prepareReply(
    input: Parameters<typeof prepare>[0],
    source: ReplySource,
    how: Parameters<typeof prepare>[2],
  ) {
    if (!("sound" in source)) return prepare(input, source.words, how);
    return prepare(input, { sound: source.sound }, how).catch(
      (error: unknown) => {
        if (input.signal?.aborted) throw error;
        return prepare(input, source.words, how);
      },
    );
  }

  // What Piper says for `text`, or what it said before for a phrase kept
  // ready, such as "One moment", so a reply that's always the same needs no
  // wait for Piper.
  function said(
    at: PiperEndpoint,
    text: string,
    language: SpeechLanguage,
    signal: AbortSignal,
    onSynthesis?: () => void,
  ): AsyncIterable<SpeechAudio> & AsyncIterator<SpeechAudio> {
    const spoken = () => {
      onSynthesis?.();
      return synthesize({
        ...at,
        text,
        voice: languages[language].voice,
        idleMs: speechIdleMs,
        signal,
      });
    };
    const key = keyOf(language, text);
    if (!isKept(key)) return spoken();
    return (async function* () {
      const ready = keptSpeech.get(key);
      if (ready) {
        yield* ready;
        return;
      }
      const chunks: SpeechAudio[] = [];
      for await (const audio of spoken()) {
        chunks.push(audio);
        yield audio;
      }
      if (!signal.aborted && chunks.length > 0 && isKept(key)) {
        keptSpeech.set(key, chunks);
      }
    })();
  }

  // A request's reply, made ready for its speaker's run: its address, once
  // there is sound to play and its turn has come.
  async function replyWith(
    input: {
      signal?: AbortSignal;
      onPlayback?: (finished: boolean) => void;
      readyBy?: number;
    },
    made: (how: Parameters<typeof prepare>[2]) => ReturnType<typeof prepare>,
  ) {
    let told = "";
    const announcement = await made({
      finishing: true,
      tell: async (url: string) => {
        input.signal?.throwIfAborted();
        told = url;
      },
      playbackGraceMs: replyPlaybackGraceMs,
      readyBy: input.readyBy,
    });
    const onPlayback = input.onPlayback;
    if (onPlayback) {
      void announcement.playback.then((outcome) => {
        if (outcome !== "withdrawn") onPlayback(outcome === "finished");
      });
    }
    return told;
  }

  function updateSpeaker(id: string, device: DeviceInfo | null) {
    const announces = Boolean(announcementCapability(device));
    const listens =
      device?.capabilities.some(
        (part) => part.kind === "audio" && part.features.listens,
      ) ?? false;
    if (announces === announcers.has(id) && listens === listeners.has(id))
      return false;
    if (announces) announcers.add(id);
    else announcers.delete(id);
    if (listens) listeners.add(id);
    else listeners.delete(id);
    return true;
  }

  return {
    // Forgets the phrases no longer kept and says the new ones in the
    // voices that have loaded.
    keptPhrasesChanged() {
      const keys = new Set(
        keptPhrases().map(({ language, text }) => keyOf(language, text)),
      );
      for (const key of keptSpeech.keys()) {
        if (!keys.has(key)) keptSpeech.delete(key);
      }
      if (warming) requestKeptPhrases(warming);
    },

    start() {
      if (running) return;
      running = true;
      announcers.clear();
      listeners.clear();
      for (const device of options.devices.list()) {
        updateSpeaker(device.id, device);
      }
      reconcile();
    },

    deviceChanged(change: DeviceChange) {
      if (updateSpeaker(change.id, change.after)) reconcile();
    },

    /** Keeps Piper available through a request's last reply. */
    keepRepliesReady() {
      replying++;
      reconcile();
      return () => {
        replying--;
        reconcile();
      };
    },

    /**
     * Whether speech recognition runs changed: Piper runs for its replies
     * while it does, beside what announcements need.
     */
    hearingChanged() {
      reconcile();
    },

    areaChanged() {
      reconcile();
      // What hasn't reached a speaker yet isn't said once agents may not speak.
      if (!options.areaOn()) options.announcements.withdrawUnfetched();
    },

    /**
     * Says `text` on a smart speaker in the language's voice, as `actor`,
     * after what the speaker has still to say: resolves once the speaker has
     * been told to play it, with whether all of it was then encoded still to
     * come. `beforeTelling` runs then, and may throw to keep it from the
     * speaker, as when the speaker was muted while it waited. Throws
     * SpeechUnavailable while the speech service or the host's address isn't
     * there or the speech fails before any sound, SpeechSwitchedOff once AI
     * agents may no longer speak before the speaker is told, and the
     * announcement's own refusal while too many wait. A request's reply
     * that follows its "One moment" is `finishing`: it's said whether or
     * not AI agents may speak.
     */
    async speak(input: {
      device: string;
      text: string;
      language: SpeechLanguage;
      actor: Actor;
      finishing?: true;
      // A request's reply that only confirms what worked: the success
      // chime, or the words where it can't play.
      confirmation?: boolean;
      // A request's reply that reports a problem: the error chime first.
      problem?: boolean;
      beforeTelling?: () => void;
      onSynthesisStarted?: () => void;
      onDelivery?: (fetched: boolean) => void;
      signal?: AbortSignal;
    }) {
      const how = announcing(input.device, input.actor, input.finishing);
      const announcement = await prepareReply(input, replySource(input), how);
      const onDelivery = input.onDelivery;
      if (onDelivery) {
        void announcement.delivery
          .then((outcome) => {
            if (outcome !== "withdrawn") onDelivery(outcome === "fetched");
          })
          .catch((error: unknown) => {
            options.log(
              `Speech couldn't record delivery: ${error instanceof Error ? error.message : String(error)}`,
            );
          });
      }
      return { encoded: announcement.encoded };
    },

    /**
     * Plays the error chime on a smart speaker after a request of its
     * failed, as `actor`, after what the speaker has still to say and
     * whether or not AI agents may speak, since it finishes what someone
     * asked: resolves once the speaker has been told to play it. Needs no
     * Piper. Throws as `speak` does, and SpeechUnavailable without an error
     * chime.
     */
    async playError(input: {
      device: string;
      actor: Actor;
      beforeTelling?: () => void;
      signal?: AbortSignal;
    }) {
      const sound = options.errorChime;
      if (!sound) throw new SpeechUnavailable("There's no error chime.");
      await prepare(
        input,
        { sound },
        {
          ...announcing(input.device, input.actor, true),
          replaceable: true,
        },
      );
    },

    /**
     * Makes `text` ready as a request's reply on the smart speaker that
     * heard it, after what the speaker has still to say, whether or not AI
     * agents may speak, since it finishes someone's request: resolves with
     * its address once there is sound to play and its turn has come, for the
     * speaker's run to hand on. Throws as `speak` does.
     */
    async reply(input: {
      device: string;
      text: string;
      language: SpeechLanguage;
      // Words that only confirm an action that worked: the success chime
      // plays in their place, or they're said where it can't.
      confirmation?: boolean;
      // Words that report a problem: the error chime plays before them.
      problem?: boolean;
      signal?: AbortSignal;
      onPlayback?: (finished: boolean) => void;
      // Timestamp in ms when any playable sound can go, short of the
      // usual lead, as before "One moment".
      readyBy?: number;
    }): Promise<string> {
      return replyWith(input, (how) =>
        prepareReply(input, replySource(input), how),
      );
    },

    /**
     * Makes the success chime ready as a request's reply, as the Assistant
     * starts doing what was asked, before its words: resolves with its
     * address, as `reply` does. Throws SpeechUnavailable without a success
     * chime, and as `speak` does.
     */
    async replyChime(input: {
      device: string;
      signal?: AbortSignal;
      onPlayback?: (finished: boolean) => void;
    }): Promise<string> {
      const sound = options.chime;
      if (!sound) throw new SpeechUnavailable("There's no success chime.");
      return replyWith(input, (how) => prepare(input, { sound }, how));
    },

    stop() {
      running = false;
      desired = null;
      changing?.abort();
      stopWarmup();
    },
  };
}

export type Speech = ReturnType<typeof createSpeech>;
