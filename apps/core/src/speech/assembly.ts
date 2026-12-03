import {
  announcePermission,
  assistantAppId,
  moodType,
  speechLanguage,
  speechLanguages,
  type Hearing,
  type Language,
  type SpeechLanguage,
} from "@meetsanctum/app-sdk";

import type { AgentsCanUse } from "../agents/can-use.js";
import type { Entities } from "../entities/entities.js";
import type { ManagerClient } from "../manager.js";
import { createAnnouncements } from "./announcements.js";
import { readChime } from "./chimes.js";
import { assembleHearing, hasListeningPart } from "./hearing.js";
import { createLearning } from "./learning.js";
import { createOpenSpeech, withOpenSpeech } from "./open-speech.js";
import { createSpeech, speechService } from "./speech.js";
import { spokenPhrases } from "./spoken.js";

type HearingOptions = Parameters<typeof assembleHearing>[0];

// Smart speakers' sound, both ways: what Sanctum says on them (speech.ts),
// the runs their drivers open (hearing.ts) and what speech recognition knows
// (learning.ts). Speech owns whether Piper runs, and learning whether
// Speech-to-Phrase does: Piper runs for announcements, or while speech
// recognition does, for the replies.
export function assembleSpeakerAudio(
  config: Pick<
    Parameters<typeof assembleSpeech>[0],
    "speaker" | "manager" | "log"
  > &
    Pick<HearingOptions, "transcriber"> & {
      manager: Partial<Pick<ManagerClient, "serviceConnection">>;
      speechRetrainAfterMs?: number;
    },
  options: Pick<HearingOptions, "devices" | "apps" | "record"> & {
    places: HearingOptions["places"] & { language(): Language };
    canUse: Pick<AgentsCanUse, "areaOn">;
    // The home's moods, by the standard type whatever app keeps them.
    entities: Pick<Entities, "list">;
    // How speech recognition is doing changed.
    onHearing?: (hearing: Hearing) => void;
  },
) {
  const { manager } = config;
  const { devices, places, apps } = options;
  const language = () => speechLanguage(places.language());
  // The language Sanctum hears and speaks in now: the home's speech
  // language, or until recognition has learned it, the one before.
  const speaks = () => learning?.hearsIn() ?? language();
  let spokenLanguage: SpeechLanguage | null = null;
  // The Assistant's, while it answers requests.
  const assistant = () =>
    apps().answersRequests() ? apps().manifest(assistantAppId) : undefined;
  // Parakeet for speech Speech-to-Phrase doesn't know, wanted once it has
  // learned the home's sentences.
  const openSpeech =
    manager.serviceConnection &&
    manager.wantServiceForCore &&
    manager.releaseServiceForCore
      ? createOpenSpeech({
          manager: {
            serviceConnection: manager.serviceConnection,
            wantServiceForCore: manager.wantServiceForCore,
            releaseServiceForCore: manager.releaseServiceForCore,
          },
          log: config.log,
          onChange: () => {
            if (learning) showHearing(learning.hearing());
          },
        })
      : undefined;
  // How speech recognition is doing, with whether open speech hears too,
  // told once for each change.
  const markOpenSpeech = (hearing: Hearing): Hearing =>
    hearing.state === "ready" && openSpeech?.hears()
      ? { ...hearing, openSpeech: true }
      : hearing;
  let shownHearing: string | undefined;
  function showHearing(hearing: Hearing) {
    const next = markOpenSpeech(hearing);
    const key = JSON.stringify(next);
    if (key === shownHearing) return;
    shownHearing = key;
    options.onHearing?.(next);
  }
  const followRecognition = () =>
    openSpeech?.follow({
      wanted: learning?.wanted() ?? false,
      hears: learning?.hearsIn() != null,
    });
  const learning =
    manager.serviceConnection &&
    manager.wantServiceForCore &&
    manager.releaseServiceForCore
      ? createLearning({
          manager: {
            serviceConnection: manager.serviceConnection,
            wantServiceForCore: manager.wantServiceForCore,
            releaseServiceForCore: manager.releaseServiceForCore,
          },
          sentences: () => {
            const manifest = assistant();
            return manifest ? (manifest.sentences ?? {}) : null;
          },
          names: () => {
            const { rooms, floors } = places.list();
            return {
              room: rooms.map((room) => room.name),
              floor: floors.map((floor) => floor.name),
              light: devices
                .list()
                .filter((device) =>
                  device.capabilities.some((part) => part.kind === "light"),
                )
                .map((device) => device.name),
              mood: options.entities
                .list({ type: moodType.id })
                .map((mood) => mood.name),
            };
          },
          language,
          homeLanguage: () => places.language(),
          onWanted: () => {
            speech.speech?.hearingChanged();
            followRecognition();
          },
          onHearing: (hearing) => {
            showHearing(hearing);
            followRecognition();
            // Recognition moved to another language: speech follows it.
            const now = speaks();
            if (now === spokenLanguage) return;
            spokenLanguage = now;
            speech.speech?.languageChanged();
          },
          speakersListen: () => devices.list().some(hasListeningPart),
          retrainAfterMs: config.speechRetrainAfterMs,
          log: config.log,
        })
      : undefined;
  const speech = assembleSpeech({
    speaker: config.speaker,
    manager,
    log: config.log,
    devices,
    areaOn: () => options.canUse.areaOn(announcePermission),
    hears: () =>
      config.transcriber
        ? Boolean(config.transcriber())
        : (learning?.wanted() ?? false),
    // What the Assistant says for speech it didn't understand, kept ready
    // like "One moment".
    language: speaks,
    keptPhrases: () => {
      const replies = assistant()?.notUnderstood;
      return speechLanguages.flatMap((language) => {
        const text = replies?.[language];
        return text === undefined ? [] : [{ language, text }];
      });
    },
  });
  const hearing = assembleHearing({
    ...options,
    transcriber:
      config.transcriber ??
      (() => {
        const known = learning?.transcriber() ?? null;
        return known && openSpeech
          ? withOpenSpeech(known, openSpeech, config.log)
          : known;
      }),
    notHearing: () => learning?.notHearing() ?? "no_speech_to_text",
    language: speaks,
    notUnderstood: (language) => assistant()?.notUnderstood?.[language] ?? null,
    log: config.log,
    speech: () => speech.speech,
  });
  return {
    ...speech,
    ...hearing,
    learning,
    hearing(): Hearing {
      return (
        (learning && markOpenSpeech(learning.hearing())) ?? {
          state: "failed",
          language: places.language(),
          speechLanguage: language(),
          activeLanguage: null,
          failure: "unavailable",
        }
      );
    },
    // Speech recognition learns the home's new language, and its voice loads.
    languageChanged() {
      learning?.languageChanged();
      speech.speech?.languageChanged();
    },
    assistantChanged() {
      if (!apps().answersRequests()) hearing.listening.cancelRuns();
      learning?.changed();
      speech.speech?.keptPhrasesChanged();
    },
    async startSpeech() {
      await speech.startSpeech();
      openSpeech?.start();
      learning?.start();
    },
    async stopSpeech() {
      learning?.stop();
      await Promise.all([openSpeech?.stop(), speech.stopSpeech()]);
    },
  };
}

export function assembleSpeech(options: {
  speaker?: { host: string; port: number; publishedPort: number };
  manager: Pick<ManagerClient, "serviceUrl" | "hostStatus"> &
    Partial<
      Pick<ManagerClient, "wantServiceForCore" | "releaseServiceForCore">
    >;
  devices: Parameters<typeof createSpeech>[0]["devices"];
  areaOn: () => boolean;
  hears?: () => boolean;
  // Phrases kept ready besides the core's own.
  keptPhrases?: () => readonly { language: SpeechLanguage; text: string }[];
  // The language Sanctum speaks in now, whose voice is kept loaded.
  language?: () => SpeechLanguage;
  log: (message: string) => void;
}) {
  const { speaker, manager, devices, areaOn, log } = options;
  const { serviceUrl, hostStatus, wantServiceForCore, releaseServiceForCore } =
    manager;
  let releasing: AbortController | undefined;
  const announcements =
    speaker && wantServiceForCore && releaseServiceForCore
      ? createAnnouncements({ host: speaker.host, port: speaker.port, log })
      : undefined;
  const speech =
    speaker && announcements && wantServiceForCore && releaseServiceForCore
      ? createSpeech({
          announcements,
          manager: {
            serviceUrl,
            hostStatus,
            wantServiceForCore,
            releaseServiceForCore,
          },
          devices,
          areaOn,
          hears: options.hears,
          chime: [readChime("success")],
          errorChime: [readChime("error")],
          publishedPort: speaker.publishedPort,
          language: options.language,
          keptPhrases: () => [
            ...Object.values(spokenPhrases).flatMap((phrase) =>
              speechLanguages.map((language) => ({
                language,
                text: phrase[language],
              })),
            ),
            ...(options.keptPhrases?.() ?? []),
          ],
          log,
        })
      : undefined;

  return {
    speech,
    async startSpeech() {
      if (!announcements || !speech) {
        if (!releaseServiceForCore || releasing) return;
        releasing = new AbortController();
        const { signal } = releasing;
        void releaseServiceForCore(speechService, { signal }).catch(
          (error: unknown) => {
            if (!signal.aborted)
              log(
                `Speech couldn't stop: ${error instanceof Error ? error.message : String(error)}`,
              );
          },
        );
        return;
      }
      try {
        await announcements.start();
      } catch (error) {
        log(
          `speech: smart speakers can't fetch announcements on port ${speaker?.port} (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      speech.start();
    },
    async stopSpeech() {
      releasing?.abort();
      releasing = undefined;
      speech?.stop();
      await announcements?.stop();
    },
  };
}
