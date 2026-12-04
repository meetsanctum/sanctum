import type { AppInfo, Language, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { formatTemperature } from "@meetsanctum/ui-sdk";
import { number } from "@meetsanctum/app-sdk/words";
import { useEffect, useState } from "react";

import { productName } from "./brand";
import { coreJson } from "./core-fetch";
import { statusWords } from "./status-words";
import type { Channel } from "./system-update";
import { isShown, onShown } from "./while-shown";

// The host's status (apps/core/src/system/status.ts), for Settings → System,
// System's row, Needs attention and the dashboard's Attention tile, in the
// words they share (status-words.*.ts), in the language each is given. Sizes
// are in bytes.

export type HostProblem =
  | { kind: "power"; lastLowAt: string }
  | { kind: "storage"; free: number }
  | { kind: "heat"; celsius: number }
  | { kind: "memory"; available: number; total: number }
  | {
      kind: "service";
      service: string;
      state: "failed" | "waiting";
      problem: string | null;
      apps: string[];
    }
  | { kind: "clock" }
  | { kind: "memoryLimits" }
  | { kind: "appData"; app: string; state: "missing" | "damaged" };

export type StoragePart =
  | { kind: "devBuilds" | "software" | "system"; bytes: number }
  | { kind: "home"; bytes: number; data: number; backups: number }
  | { kind: "app"; app: string; bytes: number };

export type MemoryPart =
  | { kind: "core" | "manager" | "devBuilds" | "system"; bytes: number }
  | { kind: "app"; app: string; bytes: number; services: string[] }
  | { kind: "service"; service: string; bytes: number };

export type HostInfo = {
  model: string | null;
  os: string | null;
  bits: 32 | 64 | null;
  uptimeSeconds: number | null;
  hostname: string | null;
  memory: {
    total: number;
    available: number;
    swapTotal: number;
    swapUsed: number;
    parts: MemoryPart[];
  } | null;
  storage: {
    total: number;
    // An older core only says how much space is available to write.
    used?: number;
    free: number;
    parts: StoragePart[];
  } | null;
  processor: {
    cores: number;
    usage: number | null;
    mhz: number | null;
    celsius: number | null;
  };
  power: { low: boolean; lastLowAt: string | null } | null;
  network: {
    interface: string;
    kind: "wifi" | "ethernet" | "other";
    address: string | null;
    signalDbm: number | null;
    speedMbps: number | null;
  } | null;
  clock: boolean | null;
};

export type SystemStatus = {
  checkedAt: string;
  version: string;
  // Null, with the host, while Sanctum's updates and services don't answer.
  channel: Channel | null;
  host: HostInfo | null;
  problems: HostProblem[];
  /**
   * The services that wait for what the home has never had, as Zigbee for
   * an adapter nobody has plugged in: no problem, so nothing asks for
   * attention, and the System page says it plainly. An older core says
   * nothing of them.
   */
  notSetUp?: ServiceNotSetUp[];
};

export type ServiceNotSetUp = {
  service: string;
  problem: string | null;
  apps: string[];
};

export const systemStatus = {
  get: () => coreJson<SystemStatus>("/api/system/status"),
};

/** The host's status, asked now and every `everyMs` while `enabled`; failed while the core doesn't answer. */
export function useSystemStatus(options: {
  enabled: boolean;
  everyMs: number;
}) {
  const { enabled, everyMs } = options;
  const [status, setStatus] = useState<SystemStatus>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let isStopped = false;
    let isLoading = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelPoll = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const load = async () => {
      cancelPoll();
      isLoading = true;
      try {
        const answer = await systemStatus.get();
        if (isStopped) return;
        setStatus(answer);
        setFailed(false);
      } catch {
        if (isStopped) return;
        setFailed(true);
      } finally {
        isLoading = false;
      }
      // A hidden window asks again once it is shown.
      if (isShown()) {
        timer = setTimeout(() => {
          if (isShown()) void load();
        }, everyMs);
      }
    };
    void load();
    const stopShown = onShown(() => {
      if (!isStopped && !isLoading) void load();
    }, cancelPoll);
    return () => {
      isStopped = true;
      cancelPoll();
      stopShown();
    };
  }, [enabled, everyMs]);
  return { status, failed };
}

const wordsIn = (language: Language) => statusWords[language];

/** A service's name, as the activity log and System show it. */
export const serviceName = (language: Language, service: string) =>
  wordsIn(language).services[service] ?? service;

// Figures to three places, as Finder and iOS show sizes: "1.35 GB",
// "15.1 GB", "164 MB".
const figures = (language: Language, value: number) =>
  number(language, value, { maximumSignificantDigits: 3 });

function scaled(language: Language, bytes: number, base: number) {
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / base;
  let unit = 0;
  while (value >= base && unit < units.length - 1) {
    value /= base;
    unit += 1;
  }
  return `${figures(language, value)} ${units[unit]}`;
}

/** Storage in decimal units, as Finder counts it. */
export function formatBytes(
  language: Language,
  bytes: number,
  rounding?: "up",
) {
  if (bytes > 0 && bytes < 1000) {
    return rounding === "up"
      ? scaled(language, 1000, 1000)
      : wordsIn(language).underOneKilobyte;
  }
  if (rounding === "up" && bytes >= 1000) {
    // Round the same three significant digits up for a cleanup target.
    const place = 10 ** (Math.floor(Math.log10(bytes)) - 2);
    bytes = Math.ceil(bytes / place) * place;
  }
  return scaled(language, bytes, 1000);
}

/** Memory in binary units, as Activity Monitor counts it. */
export function formatMemory(language: Language, bytes: number) {
  if (bytes > 0 && bytes < 1024) return wordsIn(language).underOneKilobyte;
  return scaled(language, bytes, 1024);
}

/** The memory a machine is sold with: what the kernel has, rounded up. */
export const memorySize = (language: Language, total: number) =>
  `${number(language, Math.ceil(total / 1024 ** 3))} GB`;

/** "Raspberry Pi 4 Model B, 8 GB". */
export function modelText(language: Language, host: HostInfo) {
  if (!host.model) return null;
  return host.memory
    ? wordsIn(language).modelWithMemory(
        host.model,
        memorySize(language, host.memory.total),
      )
    : host.model;
}

/** "Debian 13 (trixie), 64-bit". */
export function osText(language: Language, host: HostInfo) {
  if (!host.os) return null;
  const name = host.os.replace(" GNU/Linux", "");
  return host.bits ? wordsIn(language).osWithBits(name, host.bits) : name;
}

/** How long the host has run: "4 days, 21 hours", "2 hours, 12 minutes". */
export function runningFor(language: Language, seconds: number) {
  const words = wordsIn(language);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) {
    return hours > 0 ? words.daysAndHours(days, hours) : words.days(days);
  }
  if (hours > 0) {
    return minutes > 0
      ? words.hoursAndMinutes(hours, minutes)
      : words.hours(hours);
  }
  return words.minutes(Math.max(1, minutes));
}

/** Wi-Fi's signal in a word, by its level in dBm. */
export function signalWord(language: Language, dbm: number) {
  const { signal } = wordsIn(language);
  if (dbm >= -50) return signal.excellent;
  if (dbm >= -60) return signal.good;
  if (dbm >= -70) return signal.fair;
  return signal.weak;
}

export function connectionText(
  language: Language,
  network: NonNullable<HostInfo["network"]>,
) {
  const words = wordsIn(language);
  switch (network.kind) {
    case "wifi":
      return network.signalDbm === null
        ? words.wifi
        : words.wifiWithSignal(signalWord(language, network.signalDbm));
    case "ethernet":
      return network.speedMbps === null
        ? words.ethernet
        : words.ethernetAt(
            network.speedMbps >= 1000
              ? words.gigabits(figures(language, network.speedMbps / 1000))
              : words.megabits(number(language, network.speedMbps)),
          );
    default:
      return network.interface;
  }
}

/** "4 cores at 1.8 GHz". */
export function processorText(
  language: Language,
  processor: HostInfo["processor"],
) {
  const words = wordsIn(language);
  const speed =
    processor.mhz === null
      ? null
      : processor.mhz >= 1000
        ? `${figures(language, processor.mhz / 1000)} GHz`
        : `${number(language, processor.mhz)} MHz`;
  const cores = words.cores(processor.cores);
  return speed ? words.coresAt(cores, speed) : cores;
}

// Where a Raspberry Pi slows itself down, and where it gets close.
export const hotCelsius = 80;
const warmCelsius = 70;

export function temperatureWord(language: Language, celsius: number) {
  const { temperature } = wordsIn(language);
  if (celsius >= hotCelsius) return temperature.hot;
  if (celsius >= warmCelsius) return temperature.warm;
  return temperature.normal;
}

const temperature = (celsius: number, unit: TemperatureUnit) =>
  formatTemperature(celsius, unit, { whole: true });

/** "18:40", or "1 Nov, 18:40" before the home's today. */
export function lastAtText(
  language: Language,
  clock: HomeClock,
  iso: string,
  now = new Date(),
) {
  const at = new Date(iso);
  const time = clock.timeText(at);
  return clock.date(at) === clock.date(now)
    ? time
    : wordsIn(language).dayAndTime(clock.dayText(at), time);
}

// What an app's name is, for the fix of a problem with its data.
type AppNames = (id: string) => string;

/** A problem in a few words, leading its row: "Power supply too weak". */
export function problemTitle(
  language: Language,
  problem: HostProblem,
  unit: TemperatureUnit,
) {
  const { problems } = wordsIn(language);
  switch (problem.kind) {
    case "power":
      return problems.power;
    case "storage":
      return problems.storage(formatBytes(language, problem.free));
    case "heat":
      return problems.heat(temperature(problem.celsius, unit));
    case "memory":
      return problems.memory;
    case "service":
      return problem.state === "failed"
        ? problems.serviceStopped(serviceName(language, problem.service))
        : problems.serviceNotRunning(serviceName(language, problem.service));
    case "clock":
      return problems.clock;
    case "memoryLimits":
      return problems.memoryLimits;
    case "appData":
      return problem.state === "damaged"
        ? problems.appDataDamaged
        : problems.appDataMissing;
  }
}

/** What a service that has no memory beside the apps does, and what helps. */
export function memoryWaitWords(
  language: Language,
  problem: string,
): string | undefined {
  if (/^Not enough memory/.test(problem)) {
    return wordsIn(language).serviceFixes.needsMemory;
  }
}

// What a service's own problem means, and what to do. The manager says
// why it can't start Zigbee's bridge, or that a service the core asked for
// has no memory beside the apps; anything else starts again by itself.
// An adapter of a type the manager can't tell is chosen on the command
// line, which the install guide shows.
function serviceFix(language: Language, problem: { problem: string | null }) {
  const { serviceFixes } = wordsIn(language);
  const text = problem.problem ?? "";
  if (/^No Zigbee coordinator/.test(text)) {
    return serviceFixes.noZigbeeAdapter;
  }
  if (/^The Zigbee coordinator .* is not plugged in/.test(text)) {
    return serviceFixes.zigbeeAdapterUnplugged;
  }
  if (/^Several possible Zigbee coordinators/.test(text)) {
    return serviceFixes.severalZigbeeAdapters;
  }
  if (/^Choose the adapter type/.test(text)) {
    return serviceFixes.zigbeeAdapterType;
  }
  return memoryWaitWords(language, text) ?? serviceFixes.startsAgain;
}

/** What a service that was never set up says on the System page, and what starts it. */
export function notSetUpWords(language: Language, waiting: ServiceNotSetUp) {
  return {
    title: wordsIn(language).notSetUp(serviceName(language, waiting.service)),
    detail: serviceFix(language, waiting),
  };
}

/**
 * Whether the app only waits for a service the home never set up: its own
 * start says it waits, and it asked for such a service. A wait of the core's,
 * for its container or its data, needs attention whatever the app uses.
 */
export function isWaitingForSetUp(
  app: AppInfo,
  notSetUp: readonly ServiceNotSetUp[],
) {
  return (
    app.state === "waiting" &&
    app.run?.waitingFor?.code === "own" &&
    notSetUp.some((each) => each.apps.includes(app.id))
  );
}

/**
 * What Add devices says while no app can add any because the home never
 * set up what one needs: what to plug in.
 */
export function addDevicesHint(
  language: Language,
  apps: readonly AppInfo[],
  notSetUp: readonly ServiceNotSetUp[] = [],
) {
  return notSetUp.some(
    (each) =>
      each.service === "zigbee2mqtt" &&
      apps.some((app) => isWaitingForSetUp(app, [each])),
  )
    ? wordsIn(language).plugInZigbee
    : undefined;
}

/** What to do about a problem, under its title. */
export function problemFix(
  language: Language,
  clock: HomeClock,
  problem: HostProblem,
  appName: AppNames,
  now = new Date(),
) {
  const { fixes } = wordsIn(language);
  switch (problem.kind) {
    case "power":
      return fixes.power(lastAtText(language, clock, problem.lastLowAt, now));
    case "storage":
      return fixes.storage;
    case "heat":
      return fixes.heat;
    case "memory":
      return fixes.memory;
    case "service":
      return serviceFix(language, problem);
    case "memoryLimits":
      return fixes.memoryLimits;
    case "appData":
      return fixes.appData(appName(problem.app));
    case "clock":
      return fixes.clock;
  }
}

/**
 * A problem as the dashboard's Attention tile says it: the thing above and
 * its state under it, as a device's and an app's tile read, "Storage" over
 * "Almost full". A service that never ran is not running; one that ran and
 * stopped has stopped.
 */
export function problemTile(
  language: Language,
  problem: HostProblem,
): {
  title: string;
  value: string;
} {
  const { tiles } = wordsIn(language);
  switch (problem.kind) {
    case "power":
      return { title: tiles.power, value: tiles.tooWeak };
    case "storage":
      return { title: tiles.storage, value: tiles.almostFull };
    case "heat":
      return { title: productName, value: tiles.tooHot };
    case "memory":
      return { title: tiles.memory, value: tiles.low };
    case "service":
      return {
        title: serviceName(language, problem.service),
        value: problem.state === "failed" ? tiles.stopped : tiles.notRunning,
      };
    case "clock":
      return { title: tiles.clock, value: tiles.notSet };
    case "memoryLimits":
      return { title: tiles.memory, value: tiles.limitsOff };
    case "appData":
      return {
        title: tiles.appData,
        value: problem.state === "damaged" ? tiles.damaged : tiles.missing,
      };
  }
}

/** What the verdict says is fine: "Storage, memory, temperature and power are fine". */
export function fineText(language: Language, host: HostInfo) {
  return wordsIn(language).fine(
    !!host.storage,
    !!host.memory,
    host.processor.celsius !== null,
    !!host.power,
  );
}

/** What follows "Everything's running" on System's row: "6.92 GB free · 57°C". */
export function fineDetail(
  language: Language,
  host: HostInfo,
  unit: TemperatureUnit,
) {
  return [
    host.storage &&
      wordsIn(language).free(formatBytes(language, host.storage.free)),
    host.processor.celsius !== null &&
      temperature(host.processor.celsius, unit),
  ]
    .filter(Boolean)
    .join(" · ");
}
