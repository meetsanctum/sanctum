import type { ActivityInfo } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";

import { productName } from "../brand";
import { durationText } from "../device-history-data";
import { formatBytes, memoryWaitWords, serviceName } from "../system-status";
import { byWords } from "./actors";
import type { Words } from "./entries";
import { logWords } from "./log-words";
import { setupEntryWords } from "./setup-words";

// How the activity log's entries of Sanctum itself read: its starts,
// restarts, shutdowns and updates, its services, and the apps' versions it
// changes.

const wordsIn = (language: Language) => setupEntryWords[language].system;

const serviceOf = (language: Language, detail: ActivityInfo["detail"]) =>
  detail?.service === undefined || detail.service === null
    ? wordsIn(language).aService
    : serviceName(language, String(detail.service));

function updateEnd(language: Language, entry: ActivityInfo): Words {
  const words = wordsIn(language);
  const version = String(entry.detail?.version ?? "");
  const from = entry.detail?.from ? String(entry.detail.from) : undefined;
  switch (entry.detail?.outcome) {
    case "updated":
      return {
        title: words.updated(version),
        detail: productName,
        problem: false,
      };
    case "unchanged":
      return { title: words.upToDate, detail: productName, problem: false };
    case "rolled-back":
      return {
        title: words.updateDidntWork(version),
        detail: words.wentBack(from),
        problem: true,
      };
    default:
      return {
        title: words.updateDidntWork(version),
        detail: words.nothingChanged,
        problem: true,
      };
  }
}

// What a service's problem says, in the household's words.
function problemWords(language: Language, problem: unknown) {
  const words = wordsIn(language);
  const text = String(problem ?? "");
  // The manager's problems, as it writes them in English.
  if (/^No Zigbee coordinator/.test(text)) return words.noAdapter;
  if (/is not plugged in/.test(text)) return words.adapterGone;
  if (/^Several possible/.test(text)) return words.severalAdapters;
  if (/^Choose the adapter type/.test(text)) return words.chooseAdapterType;
  const memory = memoryWaitWords(language, text);
  return memory ? words.memory(memory) : words.triesAgain;
}

// An app's change of version, which Sanctum makes, by the name the entry
// kept for once the app is gone.
function versionEntry(language: Language, entry: ActivityInfo): Words {
  const words = wordsIn(language);
  const kept = entry.detail?.name;
  const name =
    entry.app?.name ??
    (typeof kept === "string" ? kept : null) ??
    logWords[language].who.app;
  const from = String(entry.detail?.from ?? "");
  const to = String(entry.detail?.to ?? "");
  const ok = entry.outcome === "ok";
  if (entry.action === "version.update") {
    return ok
      ? {
          title: words.updatedApp(name, to),
          detail: productName,
          problem: false,
        }
      : {
          title: words.didntStart(name, to),
          detail: words.itWentBack(from),
          problem: true,
        };
  }
  return ok
    ? {
        title: words.appWentBack(name, to),
        detail: productName,
        problem: false,
      }
    : {
        title: words.couldntGoBack(name, to),
        detail: words.stayedOn(from),
        problem: true,
      };
}

export function systemEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
): Words | null {
  const words = wordsIn(language);
  const detail = entry.detail;
  const ok = entry.outcome === "ok";
  const by = () => byWords(language, clock, entry);
  switch (entry.action) {
    case "version.update":
    case "version.back":
      return versionEntry(language, entry);
    case "sanctum.start": {
      const stoppedAt = detail?.stoppedAt
        ? Date.parse(String(detail.stoppedAt))
        : null;
      const off =
        stoppedAt !== null
          ? words.wasOff(
              clock.timeText(stoppedAt),
              durationText(language, (Date.parse(entry.at) - stoppedAt) / 1000),
            )
          : detail?.unexpected
            ? words.stoppedUnexpectedly
            : words.version(String(detail?.version ?? ""));
      return { title: words.started, detail: off, problem: false };
    }
    case "update.start":
      return {
        title: ok ? words.updateStarted : words.updateCouldntStart,
        detail: by(),
        problem: !ok,
      };
    case "sanctum.restart":
      return {
        title: ok ? words.restarted : words.couldntRestart,
        detail: by(),
        problem: !ok,
      };
    case "sanctum.shutdown":
      return {
        title: ok ? words.shutDown : words.couldntShutDown,
        detail: by(),
        problem: !ok,
      };
    case "sanctum.space.free": {
      const freed = detail?.freed;
      return {
        title: !ok
          ? words.couldntFreeSpace
          : typeof freed === "number"
            ? words.freed(formatBytes(language, freed))
            : words.freedSpace,
        detail: by(),
        problem: !ok,
      };
    }
    case "update.end":
      return updateEnd(language, entry);
    case "restore":
      return {
        title: words.restored,
        detail: words.restoredWhy,
        problem: false,
      };
    case "restore.dismiss":
      return { title: words.restoreNoticeAway, detail: by(), problem: false };
    case "service.start":
      return {
        title: words.serviceStarted(serviceOf(language, detail)),
        detail: productName,
        problem: false,
      };
    case "service.restart":
      return {
        title: words.serviceStartedAgain(serviceOf(language, detail)),
        detail: words.hadStopped,
        problem: false,
      };
    case "service.stop":
      return {
        title: words.serviceStopped(serviceOf(language, detail)),
        detail: words.noAppNeedsIt,
        problem: false,
      };
    case "service.fail":
      return {
        title: words.serviceFailed(serviceOf(language, detail)),
        detail: words.startsAgain,
        problem: true,
      };
    case "service.wait":
      return {
        title: words.serviceCouldntStart(serviceOf(language, detail)),
        detail: problemWords(language, detail?.problem),
        problem: true,
      };
    case "zigbee.adapter":
      return {
        title: words.zigbeeAdapter,
        detail: detail?.by === "person" ? words.chosenByHand : productName,
        problem: false,
      };
  }
  return null;
}
