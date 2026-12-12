import {
  attentionOf,
  permissionWords,
  type AppInfo,
  type AttentionReason,
  type DeviceInfo,
  type Language,
  type Room,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { compare } from "@meetsanctum/app-sdk/words";

import {
  isGivenUp,
  isWaitingForUpdateTurn,
  looksRunning,
  pausedFor,
  stateShort,
  waitingWords,
  wentBackWords,
} from "./app-state";
import { isStoppedFor, waitingAttentionText } from "./app-update-waiting";
import { appBriefWord, isInUpdate } from "./app-status";
import { attentionWords } from "./attention-words";
import { productName } from "./brand";
import { roomName } from "./device-parts";
import {
  isWaitingForSetUp,
  problemTile,
  problemTitle,
  type HostProblem,
  type ServiceNotSetUp,
} from "./system-status";

// What needs attention: the apps that aren't running and the devices that
// need someone to do something, the most pressing first, in the words
// Settings' section and the dashboard's Attention tile share. Each is a
// condition that holds now and clears itself once dealt with, on every
// client at once, so nothing is dismissed or kept.

/** A device that needs attention, and why, the most pressing reason first. */
export type Attention = { device: DeviceInfo; reasons: AttentionReason[] };

const rank: Record<AttentionReason, number> = {
  left: 0,
  problem: 1,
  offline: 2,
  off: 3,
  room: 4,
};

/** Which reasons are problems, in red with a sign; a room to choose is not. */
export const isProblem = (reason: AttentionReason) => reason !== "room";

/** How a reason sorts, the most pressing first. */
export const rankOf = (reason: AttentionReason) => rank[reason];

// How long a driver that has just started gives its devices to answer before
// one that doesn't is news: a network's devices come back over some seconds.
export const answerWithinMs = 60_000;

/** When a running driver's devices have had time to answer. */
export const driverAnswersBy = (app: AppInfo | undefined) =>
  app?.state === "running" && app.run
    ? Date.parse(app.run.since) + answerWithinMs
    : 0;

/** A device's reasons, excluding an expected interruption by its driver. */
export function deviceAttentionReasons(
  device: DeviceInfo,
  homeHasRooms: boolean,
  app: AppInfo | undefined,
  now: number,
) {
  const interrupted =
    app &&
    (app.state === "off" || isInUpdate(app) || now < driverAnswersBy(app));
  return attentionOf(device, homeHasRooms).filter(
    (reason) => reason !== "offline" || !interrupted,
  );
}

/**
 * The devices that need attention, the most pressing first, then by name. Being
 * offline isn't news while someone has turned off the app that drives a device,
 * while that app updates, which Home's Apps tile says, or in the minute after
 * it starts, while its devices come back.
 */
export function needingAttention(
  language: Language,
  devices: readonly DeviceInfo[],
  rooms: readonly Room[],
  apps: readonly AppInfo[],
  now = Date.now(),
): Attention[] {
  const compareNames = compare(language);
  const drivers = new Map(apps.map((app) => [app.id, app]));
  return devices
    .map((device) => ({
      device,
      reasons: deviceAttentionReasons(
        device,
        rooms.length > 0,
        drivers.get(device.driver),
        now,
      ),
    }))
    .filter((each) => each.reasons.length > 0)
    .sort(
      (a, b) =>
        rank[a.reasons[0]!] - rank[b.reasons[0]!] ||
        compareNames(a.device.name, b.device.name),
    );
}

// Not when someone chose to: that needs nobody.
const wentBackFor = (app: AppInfo) => {
  const update = app.run?.update;
  return update?.stage === "wentBack" &&
    !update.chosen &&
    app.state === "running"
    ? update
    : undefined;
};

/**
 * Whether Needs attention lists it: one that needs someone, one paused, and one
 * that has been waiting a while. One on its way back is news to nobody.
 */
function worthTelling(app: AppInfo, notSetUp: readonly ServiceNotSetUp[]) {
  // A newer version waits for someone to allow what it needs.
  if (app.waiting) return true;
  // It runs, but someone may want to know it isn't on the version it should be.
  if (wentBackFor(app)?.triesAgain === false) return true;
  // A routine wait for the update slot needs no help.
  if (looksRunning(app) || isWaitingForUpdateTurn(app)) return false;
  return (
    isGivenUp(app) ||
    app.state === "paused" ||
    // One that waits for a service the home never set up, as Zigbee for an
    // adapter nobody has plugged in, waits for nothing that went wrong.
    (app.state === "waiting" &&
      app.run?.attention === true &&
      !isWaitingForSetUp(app, notSetUp))
  );
}

/**
 * The installed apps that aren't running, those that stopped first, then by
 * name; without those that only wait for a service the home never set up.
 */
export function appsNotRunning(
  language: Language,
  apps: readonly AppInfo[],
  notSetUp: readonly ServiceNotSetUp[] = [],
): AppInfo[] {
  const compareNames = compare(language);
  const rank = (app: AppInfo) => (isStopped(app) ? 0 : 1);
  return apps
    .filter((app) => worthTelling(app, notSetUp))
    .sort((a, b) => rank(a) - rank(b) || compareNames(a.name, b.name));
}

// When it began waiting, on the home clock.
export const clockTime = (clock: HomeClock, since: string | undefined) =>
  since ? clock.timeText(new Date(since)) : "";

/**
 * Whether an app's line is a problem: one that stopped, as one that can't run
 * the version it had until someone allows a newer one.
 */
export const isStopped = (app: AppInfo) =>
  isGivenUp(app) || (!!app.waiting && isStoppedFor(app, app.waiting));

/**
 * What leads an app's line: what is wrong and what to do. A stopped app is
 * a problem; a paused one is not, since someone switched off what it needs, and
 * nor is one waiting, which starts by itself.
 */
export function appAttentionText(
  language: Language,
  clock: HomeClock,
  app: AppInfo,
) {
  const words = attentionWords[language].apps;
  // The version it has failing says so first.
  if (app.waiting && !isGivenUp(app)) {
    return waitingAttentionText(language, app, app.waiting);
  }
  const back = wentBackFor(app);
  if (back) return wentBackWords(language, app, back);
  switch (app.state) {
    case "stopped":
      return words.notRunningRestart;
    case "failed":
      return words.notRunningGivenUp;
    case "waiting":
      return words.waitingSince(
        waitingWords(language, app),
        clockTime(clock, app.run?.since),
      );
    default: {
      const permission = pausedFor(app);
      return words.paused(
        permission ? permissionWords(language, permission.id).title : undefined,
      );
    }
  }
}

/** What a screen reader hears of an app that isn't running. */
export function appAttentionSpoken(language: Language, app: AppInfo) {
  const words = attentionWords[language].spokenApps;
  if (app.waiting && !isGivenUp(app)) {
    return isStoppedFor(app, app.waiting)
      ? words.notRunning(app.name)
      : words.versionWaiting(app.name, app.waiting.version);
  }
  if (wentBackFor(app)) return words.wentBack(app.name, app.version);
  if (isGivenUp(app)) return words.notRunning(app.name);
  return app.state === "waiting"
    ? words.waiting(app.name)
    : words.paused(app.name);
}

// What its driver says is wrong with it, in the words it declares.
const problemWords = (language: Language, device: DeviceInfo) =>
  device.problem?.words ?? attentionWords[language].somethingWrong;

/**
 * What leads a device's line for a reason: what is wrong and what to do.
 * What must stay on and is off says since when, where its device has said.
 */
export function attentionText(
  language: Language,
  reason: AttentionReason,
  device: DeviceInfo,
  clock?: HomeClock,
) {
  if (reason === "problem") return problemWords(language, device);
  if (reason === "off" && clock) {
    const since = offSince(device);
    if (since) {
      // A time today, a day before: "Off since 09:12", "Off since 3 Dec".
      const today = clock.date(since) === clock.date();
      return attentionWords[language].offSince(
        today ? clock.timeText(since) : clock.dayText(since),
      );
    }
  }
  return attentionWords[language].lead[reason];
}

// When a device's switch that is off last changed, if it has said.
function offSince(device: DeviceInfo) {
  const off = device.capabilities.find(
    (each) => each.kind === "switch" && each.state?.on === false,
  );
  return off?.changedAt ? new Date(off.changedAt) : null;
}

// What a reason says after the one that leads.
function following(
  language: Language,
  reason: AttentionReason,
  device: DeviceInfo,
) {
  return reason === "problem"
    ? problemWords(language, device)
    : attentionWords[language].following[reason];
}

/** The rest of a row's line: the reasons after the first, its room and what its driver calls it. */
export function attentionDetail(
  language: Language,
  device: DeviceInfo,
  reasons: readonly AttentionReason[],
  rooms: readonly Room[],
) {
  return [
    ...reasons.map((reason) => following(language, reason, device)),
    roomName(rooms, device.roomId),
    device.driverName !== device.name ? device.driverName : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A reason in a word or two, for the Attention tile. */
export function attentionShort(
  language: Language,
  reason: AttentionReason,
  device: DeviceInfo,
) {
  const words = attentionWords[language].short;
  if (reason !== "problem") return words[reason];
  return device.problem?.repair ? words.repair : words.notWorking;
}

/** What a screen reader hears of a device that needs attention. */
export function attentionSpoken(
  language: Language,
  reason: AttentionReason,
  device: DeviceInfo,
) {
  const words = attentionWords[language].spokenDevices;
  return reason === "problem"
    ? words.problem(device.name, problemWords(language, device))
    : words[reason](device.name);
}

/**
 * The dashboard's Attention tile, while Sanctum, any app or any device
 * needs attention: Sanctum, one app or one device by its name and what is
 * wrong, opening Status or Settings; several by how many, opening Settings.
 */
export function attentionTile(
  language: Language,
  needing: readonly Attention[],
  sanctum: readonly HostProblem[] = [],
  unit: TemperatureUnit = "celsius",
  // The apps that aren't running (appsNotRunning).
  apps: readonly AppInfo[] = [],
) {
  if (needing.length === 0 && sanctum.length === 0 && apps.length === 0) {
    return null;
  }
  const words = attentionWords[language].tile;
  const spoken = [
    ...(sanctum.length > 0
      ? [
          words.hostProblems(
            sanctum
              .map((each) => problemTitle(language, each, unit))
              .join(", "),
          ),
        ]
      : []),
    ...apps.map((app) => appAttentionSpoken(language, app)),
    ...needing.map(({ device, reasons }) =>
      attentionSpoken(language, reasons[0]!, device),
    ),
  ];
  const problem =
    sanctum.length > 0 ||
    apps.some(isStopped) ||
    needing.some(({ reasons }) => reasons.some(isProblem));
  if (apps.length === 1 && needing.length === 0 && sanctum.length === 0) {
    const [app] = apps as [AppInfo];
    return {
      title: app.name,
      value:
        app.waiting && !isGivenUp(app)
          ? isStoppedFor(app, app.waiting)
            ? words.notRunning
            : words.versionWaits(app.waiting.version)
          : wentBackFor(app)
            ? words.backOn(app.version)
            : app.state === "paused"
              ? appBriefWord(language, "paused")
              : (stateShort(language, app) ?? words.notRunning),
      label: spoken[0]!,
      problem,
      opens: "settings" as const,
    };
  }
  if (needing.length === 0 && apps.length === 0) {
    return {
      // One problem by what it is and how; several by their number, so the
      // first does not stand for the rest.
      ...(sanctum.length === 1
        ? problemTile(language, sanctum[0]!)
        : { title: productName, value: words.problems(sanctum.length) }),
      label: spoken[0]!,
      problem,
      opens: "status" as const,
    };
  }
  if (needing.length === 1 && sanctum.length === 0 && apps.length === 0) {
    const [{ device, reasons }] = needing as [Attention];
    return {
      title: device.name,
      value: attentionShort(language, reasons[0]!, device),
      label: spoken[0]!,
      problem,
      opens: "settings" as const,
    };
  }
  // "Sanctum, Moods, 2 devices".
  const count = [
    ...(sanctum.length > 0 ? [productName] : []),
    ...(apps.length === 1
      ? [apps[0]!.name]
      : apps.length > 1
        ? [words.apps(apps.length)]
        : []),
    ...(needing.length > 0 ? [words.devices(needing.length)] : []),
  ].join(", ");
  return {
    title: words.title,
    value: count,
    label: words.label(count, spoken.join(", ")),
    problem,
    opens: "settings" as const,
  };
}
