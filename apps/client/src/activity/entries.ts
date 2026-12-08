import type { ActivityInfo, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";

import { byWords, triggerWords, whoWords } from "./actors";
import { aiEntry } from "./ai-entries";
import {
  deviceEntry,
  deviceName,
  spanWords,
  type HeatsOnly,
} from "./device-entries";
import { logWords } from "./log-words";
import { setupEntry } from "./setup-entries";
import { systemEntry } from "./system-entries";

// How an entry of the activity log reads: a title saying what happened, and
// a line saying who did it and with which app, or what a press or a run led
// to. In a device's own list the title leaves its name out; in the home's,
// it starts with it. Who is a person by name, a shared device by its name
// then, an app, an automation with what started it, a remote's press,
// Outside Sanctum for a change at the device, or Sanctum itself: never the
// machine. Each kind of entry reads in its own file: devices', setup's,
// AI's and Sanctum's.

export type Where = "device" | "home";

export type Words = {
  title: string;
  detail: string;
  /** It failed or was refused: shown with an icon and words in red. */
  problem: boolean;
};

/** A room's name by its id, from the places the client has. */
export type RoomNames = (id: string) => string | null;

function runEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
): Words {
  const words = logWords[language].run;
  const name = entry.run?.name ?? entry.subject?.name ?? undefined;
  const status = String(entry.detail?.status ?? "");
  const detail =
    entry.who.kind === "workflow" && entry.run
      ? triggerWords(language, clock, entry.run.trigger, entry.at, true)
      : whoWords(language, entry.who);
  if (entry.reason === "interrupted") {
    return {
      title: words.didntFinish(name),
      detail: words.stoppedWhileItRan,
      problem: true,
    };
  }
  if (status === "failed") {
    return { title: words.didntWork(name), detail, problem: true };
  }
  if (status === "partial") {
    return { title: words.someDidntWork(name), detail, problem: true };
  }
  if (status === "cancelled") {
    return { title: words.wasStopped(name), detail, problem: false };
  }
  return { title: words.ran(name), detail, problem: false };
}

/** How an entry reads, in a device's list or the home's. */
export function activityWords(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
  where: Where = "home",
  rooms: RoomNames = () => null,
  // A thermostat's target is in it.
  unit: TemperatureUnit = "celsius",
  heatsOnly: HeatsOnly = () => true,
): Words {
  const words = logWords[language];
  // An app's action about one of its devices: what it did, said of the
  // device, and how many times as a slider's steps join.
  if (entry.done && entry.subject?.type === "device") {
    const device = deviceName(language, entry, where);
    if (entry.outcome !== "ok") {
      return {
        title: words.actionDidntWork(entry.title ?? entry.action, device),
        detail: byWords(language, clock, entry),
        problem: true,
      };
    }
    return {
      title: words.done(entry.done, entry.count, device),
      detail: [
        byWords(language, clock, entry),
        entry.count > 1 ? spanWords(clock, entry) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      problem: false,
    };
  }
  if (entry.action === "workflow.run") return runEntry(language, clock, entry);
  const said =
    systemEntry(language, clock, entry) ??
    deviceEntry(language, clock, entry, where, rooms, unit, heatsOnly) ??
    aiEntry(language, clock, entry) ??
    setupEntry(language, clock, entry);
  if (said) return said;
  // An app's action, by its title.
  const title = entry.title ?? entry.action;
  return {
    title: entry.outcome === "ok" ? title : words.actionDidntWork(title),
    detail: byWords(language, clock, entry),
    problem: entry.outcome !== "ok",
  };
}
