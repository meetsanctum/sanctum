import {
  deviceTypes,
  deviceWords,
  type ActivityInfo,
  type MotionCommand,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";
import { list } from "@meetsanctum/app-sdk/words";
import { pressLabel } from "@meetsanctum/ui-sdk";

import { clearAfterWords, sensitivityLabel } from "../motion-settings";
import { degreesText, rangeText } from "../thermostat";
import { byWords, whoWords } from "./actors";
import { deviceEntryWords } from "./device-words";
import type { Failure } from "./device-words.en";
import type { RoomNames, Where, Words } from "./entries";
import { logWords } from "./log-words";

// How the activity log's entries of devices read: the commands people,
// automations and apps sent them and how those ended, remotes' presses and
// what they led to, smart speakers' requests, what devices did themselves
// and what the household changed about them; and a device's last change.

/**
 * Whether a device, by its id, is a thermostat that heats and does nothing
 * else but turn off, or one Activity doesn't know: heat turns such a one on.
 */
export type HeatsOnly = (deviceId: string) => boolean;

type Asked = {
  on?: boolean;
  brightness?: number;
  colorTemperature?: number;
  hue?: number;
  saturation?: number;
  // A thermostat's.
  mode?: string;
  heatTarget?: number;
  coolTarget?: number;
};

// What a command asked a thermostat for, if that is what it asked: its
// mode, and the target it heats or cools to or the range it keeps, in the
// home's unit.
function thermostatAsked(
  language: Language,
  asked: Asked,
  unit: TemperatureUnit,
) {
  const { mode, heatTarget, coolTarget } = asked;
  const heat = typeof heatTarget === "number" ? heatTarget : undefined;
  const cool = typeof coolTarget === "number" ? coolTarget : undefined;
  if (
    heat === undefined &&
    cool === undefined &&
    mode !== "off" &&
    mode !== "heat" &&
    mode !== "cool" &&
    mode !== "auto"
  ) {
    return null;
  }
  const range =
    (mode === undefined || mode === "auto") &&
    heat !== undefined &&
    cool !== undefined
      ? rangeText(language, unit, heat, cool)
      : undefined;
  const one = mode === "heat" ? heat : mode === "cool" ? cool : (heat ?? cool);
  return {
    mode,
    // A requested mode uses only its own target; auto can keep both.
    range,
    target:
      range === undefined && one !== undefined
        ? degreesText(language, unit, one)
        : undefined,
  };
}

const wordsIn = (language: Language) => deviceEntryWords[language];

/**
 * The device's name a title starts with in the home's list, as it is now or
 * was once it's gone; none in its own list.
 */
export function deviceName(
  language: Language,
  entry: ActivityInfo,
  where: Where,
  fallback = wordsIn(language).aDevice,
) {
  return where === "home" ? (entry.subject?.name ?? fallback) : undefined;
}

// What a command asked a light to look like: "40%, warm white".
function lookWords(language: Language, asked: Asked) {
  const words = wordsIn(language).look;
  const parts: string[] = [];
  if (asked.brightness !== undefined) {
    parts.push(words.percent(asked.brightness));
  }
  if (asked.colorTemperature !== undefined) {
    // A white light's colour, by its mireds.
    const mireds = asked.colorTemperature;
    parts.push(
      mireds >= 333
        ? words.warmWhite
        : mireds <= 200
          ? words.coolWhite
          : words.white,
    );
  } else if (asked.hue !== undefined || asked.saturation !== undefined) {
    parts.push(words.colour);
  }
  return parts.join(", ");
}

/**
 * What a command asked for, as "Turned on at 40%" or a thermostat's "Set to
 * 21°", "Set to cool at 24°" or "Set to keep 20 – 24°", with the device's
 * name in the home's list. Heat turns on a thermostat that only heats, and
 * sets one that does more to heat ("Set to heat at 21°").
 */
export function commandWords(
  language: Language,
  asked: Asked,
  device?: string,
  unit: TemperatureUnit = "celsius",
  heatsOnly = true,
) {
  const words = wordsIn(language);
  const thermostat = thermostatAsked(language, asked, unit);
  if (thermostat) {
    const { mode, range, target } = thermostat;
    if (mode === "off") return words.turnedOff(device);
    if (range) return words.keeps(range, device);
    if (mode === "heat") {
      if (!heatsOnly) {
        return target
          ? words.heatsAt(target, device)
          : words.setToMode("heat", device);
      }
      return target ? words.heatsTo(target, device) : words.turnedOn(device);
    }
    if (mode === "cool") {
      return target
        ? words.coolsAt(target, device)
        : words.setToMode("cool", device);
    }
    if (mode === "auto") {
      return target
        ? words.autoAt(target, device)
        : words.setToMode("auto", device);
    }
    return words.setTo(target!, device);
  }
  const look = lookWords(language, asked);
  if (asked.on === true) {
    return look ? words.turnedOnAt(look, device) : words.turnedOn(device);
  }
  if (asked.on === false) return words.turnedOff(device);
  return look ? words.setTo(look, device) : words.changed(device);
}

// What it did not do, by what it asked.
type Didnt = (how: Failure, device?: string) => string;

function didntOf(
  language: Language,
  asked: Asked,
  unit: TemperatureUnit,
  heatsOnly: boolean,
): Didnt {
  const didnt = wordsIn(language).didnt;
  const thermostat = thermostatAsked(language, asked, unit);
  const mode = thermostat?.mode;
  const range = thermostat?.range;
  const target = thermostat?.target;
  if (mode !== "off" && range) {
    return (how, device) => didnt.keep(range, how, device);
  }
  if (mode === "heat" && target) {
    return (how, device) => didnt.heatTo(target, how, device);
  }
  if (mode === "cool" && target) {
    return (how, device) => didnt.coolTo(target, how, device);
  }
  if (mode === "auto" && target) {
    return (how, device) => didnt.autoAt(target, how, device);
  }
  if (asked.on === true || (mode === "heat" && heatsOnly)) {
    return didnt.turnOn;
  }
  if (asked.on === false || mode === "off") return didnt.turnOff;
  if (mode === "heat" || mode === "cool" || mode === "auto") {
    return (how, device) => didnt.switchTo(mode, how, device);
  }
  if (target) return (how, device) => didnt.setTo(target, how, device);
  return didnt.change;
}

// How a command that didn't work ended.
const failureOf = (entry: ActivityInfo): Failure =>
  entry.reason === "no_answer"
    ? "noAnswer"
    : entry.outcome === "refused"
      ? "refused"
      : "failed";

// A motion sensor's settings a command asked for, if that is what it
// asked.
function motionSettings(asked: Record<string, unknown>) {
  const settings = asked as MotionCommand;
  return settings.sensitivity !== undefined ||
    settings.clearAfter !== undefined ||
    settings.indicator !== undefined
    ? settings
    : null;
}

// A motion sensor's setting changed, as "Office motion sensor's
// sensitivity set to High" in the home's list or "Sensitivity set to High"
// in its own, and what it didn't do when it didn't.
function settingWords(
  language: Language,
  settings: MotionCommand,
  device: string | undefined,
): { done: string; didnt: Didnt } {
  const words = wordsIn(language);
  if (Object.keys(settings).length > 1) {
    return {
      done: words.motion.settingsChanged(device),
      didnt: words.didnt.motionSettings,
    };
  }
  if (settings.sensitivity !== undefined) {
    const level = sensitivityLabel(language, settings.sensitivity);
    return {
      done: words.motion.sensitivity(level, device),
      didnt: (how, name) => words.didnt.sensitivity(level, how, name),
    };
  }
  if (settings.clearAfter !== undefined) {
    return {
      done: words.motion.clearAfter(
        clearAfterWords(language, settings.clearAfter),
        device,
      ),
      didnt: words.didnt.clearAfter,
    };
  }
  return settings.indicator
    ? { done: words.motion.blinks(device), didnt: words.didnt.startBlinking }
    : {
        done: words.motion.noLongerBlinks(device),
        didnt: words.didnt.stopBlinking,
      };
}

// What a press or a run led to.
function causedWords(language: Language, entry: ActivityInfo) {
  const words = logWords[language];
  const said = words.caused;
  const caused = entry.caused;
  if (entry.detail?.captured) return said.captured;
  if (!caused) return "";
  const parts: string[] = [];
  const [run] = caused.runs.map((run) => run.name ?? undefined);
  const runs = caused.runs.length;
  if (runs > 0) {
    parts.push(runs === 1 ? words.run.ran(run) : said.ranMore(run, runs - 1));
  }
  const devices = caused.devices.length;
  const changed =
    devices === 0
      ? null
      : devices === 1
        ? (caused.devices[0]!.name ?? said.aDevice)
        : said.devices(devices);
  const apps = caused.apps.map((app) => app.name ?? words.who.app);
  if (apps.length > 0 && runs === 0) {
    const named = list(language, apps);
    parts.push(
      changed
        ? said.appsChanged(named, changed, apps.length)
        : said.appsDidIt(named),
    );
  } else if (changed) {
    parts.push(runs > 0 ? said.alsoChanged(changed) : said.changed(changed));
  }
  if (parts.length === 0) {
    return entry.action === "device.press" ? said.nothingSet : said.didNothing;
  }
  if (caused.failed > 0) parts.push(said.didntAnswer(caused.failed));
  return parts.join(", ");
}

/** When the changes an entry joins happened, as "21:50–21:52". */
export function spanWords(clock: HomeClock, entry: ActivityInfo) {
  if (!entry.firstAt) return "";
  const from = clock.timeText(Date.parse(entry.firstAt));
  const to = clock.timeText(Date.parse(entry.at));
  return from === to ? "" : `${from}–${to}`;
}

function commandEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
  where: Where,
  unit: TemperatureUnit,
  heatsOnly: HeatsOnly,
): Words {
  const words = wordsIn(language);
  const onlyHeats = !entry.subject || heatsOnly(entry.subject.id);
  const asked = (entry.detail?.asked ?? {}) as Asked;
  const muted = (asked as { muted?: unknown }).muted;
  const device = deviceName(language, entry, where);
  // A remote's hold moving a light's brightness, or a smart speaker's
  // microphones muted or turned on.
  const move =
    entry.detail?.move === "up"
      ? { done: words.brightenedWhileHeld, didnt: words.didnt.brighten }
      : entry.detail?.move === "down"
        ? { done: words.dimmedWhileHeld, didnt: words.didnt.dim }
        : entry.detail?.move === "stop"
          ? { done: words.stopped, didnt: words.didnt.stop }
          : typeof entry.detail?.move !== "string" &&
              entry.detail?.capabilityKind === "audio" &&
              typeof muted === "boolean"
            ? muted
              ? { done: words.mutedMicrophones, didnt: words.didnt.mute }
              : { done: words.unmutedMicrophones, didnt: words.didnt.unmute }
            : undefined;
  // One its device did not confirm in time went again: it says so, however
  // it ended.
  const by = [
    byWords(language, clock, entry),
    entry.detail?.resent === true ? words.sentAgain : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const settings = motionSettings(asked);
  if (settings) {
    const setting = settingWords(
      language,
      settings,
      deviceName(language, entry, where, words.aMotionSensor),
    );
    if (entry.outcome === "ok") {
      return { title: setting.done, detail: by, problem: false };
    }
    return {
      title: setting.didnt(failureOf(entry), device),
      detail: by,
      problem: true,
    };
  }
  if (entry.outcome !== "ok") {
    const didnt = move?.didnt ?? didntOf(language, asked, unit, onlyHeats);
    return {
      title: didnt(failureOf(entry), device),
      detail: by,
      problem: true,
    };
  }
  if (entry.count > 1) {
    const from = (entry.detail?.from ?? {}) as Asked;
    return {
      title:
        from.brightness !== undefined && asked.brightness !== undefined
          ? words.adjustedFrom(
              entry.count,
              from.brightness,
              asked.brightness,
              device,
            )
          : words.adjusted(entry.count, device),
      detail: [by, spanWords(clock, entry)].filter(Boolean).join(" · "),
      problem: false,
    };
  }
  return {
    title: move
      ? move.done(device)
      : commandWords(language, asked, device, unit, onlyHeats),
    detail: by,
    problem: false,
  };
}

// How long a smart speaker's request took, each step from the one before.
function requestMomentWords(
  language: Language,
  detail: ActivityInfo["detail"],
) {
  const words = wordsIn(language).request;
  const at = (key: string) =>
    typeof detail?.[key] === "number" ? (detail[key] as number) : null;
  const firstSound = at("firstSoundMs");
  const stopped = at("stoppedListeningMs");
  const ready = at("replyReadyMs");
  const played = at("finishedPlayingMs");
  const late = at("lateReplyMs");
  const parts: string[] = [];
  if (stopped !== null) parts.push(words.listened(stopped - (firstSound ?? 0)));
  if (late !== null) parts.push(words.answeredAfter(late));
  else if (ready !== null && stopped !== null) {
    parts.push(words.answeredIn(ready - stopped));
  }
  if (late === null && played !== null && ready !== null) {
    parts.push(words.played(played - ready));
  }
  return parts.join(", ");
}

function declinedWords(language: Language, reason: string | null) {
  const words = wordsIn(language).declinedWhy;
  switch (reason) {
    case "assistant_off":
      return words.assistantOff;
    case "no_sentences":
      return words.noSentences;
    case "no_speech_to_text":
      return words.noSpeechToText;
    case "limited":
      return words.limited;
    default:
      return words.other;
  }
}

// What the household shows a device as, by its type's noun then.
function shownAsNoun(language: Language, type: unknown) {
  const id = deviceTypes.find((each) => each.id === type)?.id;
  if (!id) return undefined;
  const { noun } = deviceWords(language, id);
  return typeof noun === "string" ? noun : (noun?.singular ?? undefined);
}

export function deviceEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
  where: Where,
  rooms: RoomNames,
  unit: TemperatureUnit,
  heatsOnly: HeatsOnly = () => true,
): Words | null {
  const words = wordsIn(language);
  const by = byWords(language, clock, entry);
  const device = deviceName(language, entry, where);
  const ok = entry.outcome === "ok";
  const said = (title: string, detail = by) => ({
    title,
    detail,
    problem: !ok,
  });
  const battery = entry.detail?.battery;
  switch (entry.action) {
    case "device.command":
      return commandEntry(language, clock, entry, where, unit, heatsOnly);
    case "device.changed":
      return said(
        entry.detail?.on ? words.turnedOn(device) : words.turnedOff(device),
      );
    case "device.press": {
      const press = pressLabel(String(entry.detail?.action ?? ""), language);
      return {
        title:
          where === "device"
            ? words.pressed(press, entry.count)
            : words.pressedOn(
                press,
                entry.count,
                entry.subject?.name ?? undefined,
              ),
        detail: causedWords(language, entry),
        problem: (entry.caused?.failed ?? 0) > 0,
      };
    }
    case "device.announce": {
      const text = String(entry.detail?.text ?? "");
      return said(
        ok ? words.said(text, device) : words.couldntSay(text, device),
      );
    }
    // What someone asked a smart speaker, never the words: its moments.
    case "device.request": {
      const moments = requestMomentWords(language, entry.detail);
      // Speech it doesn't know: plain information, as a TV's can be.
      if (entry.reason === "not_understood") {
        return {
          ...said(words.request.notUnderstood(device), moments),
          problem: false,
        };
      }
      return said(
        ok
          ? words.request.answered(device)
          : entry.reason === "turn_ended"
            ? words.request.stoppedForNewer(device)
            : words.request.couldntAnswer(device),
        moments,
      );
    }
    // Nothing went wrong: the speaker was told no, and why.
    case "device.declined":
      return {
        ...said(
          words.request.declined(device),
          declinedWords(language, entry.reason),
        ),
        problem: false,
      };
    case "device.offline":
      return said(words.wentOffline(device), words.stoppedAnswering);
    case "device.online":
      return said(words.backOnline(device), words.answersAgain);
    // A machine's programme, from when it started to draw to when it settled.
    case "device.finished": {
      const startedAt = entry.detail?.startedAt;
      const ran =
        typeof startedAt === "string"
          ? Math.floor((Date.parse(entry.at) - Date.parse(startedAt)) / 60_000)
          : NaN;
      return said(
        words.finished(device),
        Number.isFinite(ran) && ran >= 0 ? words.ranFor(ran) : "",
      );
    }
    case "device.left":
      // The driver that said so names the network.
      return said(
        words.left(entry.app?.name ?? undefined, device),
        words.leftWhy,
      );
    case "device.quiet":
      return said(
        words.wentQuiet(device),
        typeof battery === "number"
          ? words.notHeardFromAt(battery)
          : words.notHeardFrom,
      );
    case "device.battery.low":
      return said(
        words.lowBattery(device),
        // Its charge where that is what is low, not where the device said so.
        typeof battery === "number"
          ? words.replaceSoonAt(battery)
          : words.replaceSoon,
      );
    case "device.battery.new":
      return said(
        words.newBattery(device),
        words.newBatteryFrom(String(battery), String(entry.detail?.was)),
      );
    case "device.register":
      return said(words.joined(device), "");
    case "device.update": {
      if (entry.detail && "roomId" in entry.detail) {
        const room = entry.detail.roomId
          ? rooms(String(entry.detail.roomId))
          : null;
        return said(
          entry.detail.roomId
            ? words.movedTo(room ?? undefined, device)
            : words.takenOut(device),
        );
      }
      if (entry.detail && "shownAs" in entry.detail) {
        return said(
          words.shownAs(shownAsNoun(language, entry.detail.type), device),
        );
      }
      if (entry.detail && "inRoomSummaries" in entry.detail) {
        return said(
          words.inRoomSummaries(entry.detail.inRoomSummaries === true, device),
        );
      }
      if (entry.detail && "cycleSettings" in entry.detail) {
        return said(words.cycleSettings(device));
      }
      // Its name then is the new one, so the title starts with neither.
      return {
        title: words.renamed(
          entry.detail?.name ? String(entry.detail.name) : undefined,
        ),
        detail: by,
        problem: false,
      };
    }
    case "device.remove":
      return said(ok ? words.removed(device) : words.couldntRemove(device));
    // In the words its driver declares for what's wrong.
    case "device.problem":
      return {
        ...said(
          words.hasProblem(device),
          typeof entry.detail?.problem === "string" ? entry.detail.problem : "",
        ),
        problem: true,
      };
    case "device.repair":
      return said(ok ? words.repaired(device) : words.couldntRepair(device));
    // One someone added from what its driver found.
    case "device.add":
      return said(ok ? words.added(device) : words.couldntAdd(device));
    // Home by its name then.
    case "device.home.add":
      return said(words.addedTo(dashboardOf(entry), device));
    case "device.home.remove":
      return said(words.removedFrom(dashboardOf(entry), device));
    case "device.firmware.check":
      return said(words.checkedFirmware(device));
    case "device.firmware.update":
      return said(
        ok ? words.firmwareStarted(device) : words.firmwareCouldntStart(device),
      );
    case "device.firmware.stop":
      return said(words.firmwareStopped(device));
    case "device.probe":
      return said(
        entry.reason === "no_answer"
          ? words.checkedNoAnswer(device)
          : words.checkedConnection(device),
      );
    case "device.identify":
      // Only a blink that didn't happen is kept.
      return said(words.couldntBlink(device));
    case "history.keep":
      return said(words.historyKept(device));
    case "history.forget":
      return said(words.historyNotKept(device));
  }
  return null;
}

const dashboardOf = (entry: ActivityInfo) =>
  entry.detail?.dashboard === undefined || entry.detail.dashboard === null
    ? undefined
    : String(entry.detail.dashboard);

/** The last change a device's list starts with, as "Alex turned it on at 21:52". */
export function lastChangeWords(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
) {
  const words = wordsIn(language).last;
  const who = logWords[language].who;
  const at = clock.timeText(Date.parse(entry.at));
  if (entry.source === "devices" && entry.action === "device.press") {
    return words.pressAt(
      pressLabel(String(entry.detail?.action ?? ""), language),
      at,
    );
  }
  const by =
    entry.who.kind === "press"
      ? (entry.who.name ?? who.remote)
      : whoWords(language, entry.who) || who.someone;
  if (entry.done) return words.did(by, entry.done, at);
  const asked = (
    entry.action === "device.changed"
      ? { on: entry.detail?.on }
      : (entry.detail?.asked ?? {})
  ) as Asked;
  if (entry.who.kind === "device") {
    return asked.on ? words.switchedOn(at) : words.switchedOff(at);
  }
  if (entry.count > 1) return words.adjusted(by, at);
  if (asked.on === true) return words.turnedOn(by, at);
  if (asked.on === false) return words.turnedOff(by, at);
  if (asked.brightness !== undefined) {
    return words.setTo(by, asked.brightness, at);
  }
  return words.changed(by, at);
}
