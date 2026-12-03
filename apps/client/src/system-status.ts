import type { AppInfo, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { formatTemperature } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";
import { list, number, plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import { coreJson } from "./core-fetch";
import type { Channel } from "./system-update";
import { isShown, onShown } from "./while-shown";

// The host's status (apps/core/src/system/status.ts), for Settings → System,
// System's row, Needs attention and the dashboard's Attention tile, in the
// words they share. Sizes are in bytes.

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

// The services' names, as the activity log and Status show them.
export const serviceNames: Record<string, string> = {
  zigbee2mqtt: "Zigbee",
  mosquitto: "Messaging",
  ollama: "Ollama",
  piper: "Piper",
  "speech-to-phrase": "Speech-to-Phrase",
  parakeet: "Parakeet",
};

export const serviceName = (service: string) =>
  serviceNames[service] ?? service;

// Figures to three places, as Finder and iOS show sizes: "1.35 GB",
// "15.1 GB", "164 MB".
const figures = (value: number) =>
  number("en", value, { maximumSignificantDigits: 3 });

function scaled(bytes: number, base: number) {
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / base;
  let unit = 0;
  while (value >= base && unit < units.length - 1) {
    value /= base;
    unit += 1;
  }
  return `${figures(value)} ${units[unit]}`;
}

/** Storage in decimal units, as Finder counts it. */
export function formatBytes(bytes: number, rounding?: "up") {
  if (bytes > 0 && bytes < 1000) {
    return rounding === "up" ? "1 KB" : "under 1 KB";
  }
  if (rounding === "up" && bytes >= 1000) {
    // Round the same three significant digits up for a cleanup target.
    const place = 10 ** (Math.floor(Math.log10(bytes)) - 2);
    bytes = Math.ceil(bytes / place) * place;
  }
  return scaled(bytes, 1000);
}

/** Memory in binary units, as Activity Monitor counts it. */
export function formatMemory(bytes: number) {
  if (bytes > 0 && bytes < 1024) return "under 1 KB";
  return scaled(bytes, 1024);
}

/** The memory a machine is sold with: what the kernel has, rounded up. */
export const memorySize = (total: number) =>
  `${Math.ceil(total / 1024 ** 3)} GB`;

/** "Raspberry Pi 4 Model B, 8 GB". */
export function modelText(host: HostInfo) {
  if (!host.model) return null;
  return host.memory
    ? `${host.model}, ${memorySize(host.memory.total)}`
    : host.model;
}

/** "Debian 13 (trixie), 64-bit". */
export function osText(host: HostInfo) {
  if (!host.os) return null;
  const name = host.os.replace(" GNU/Linux", "");
  return host.bits ? `${name}, ${host.bits}-bit` : name;
}

/** How long the host has run: "4 days, 21 hours", "2 hours, 12 minutes". */
export function runningFor(seconds: number) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) {
    return hours > 0
      ? `${plural("en", days, { one: "# day", other: "# days" })}, ${plural("en", hours, { one: "# hour", other: "# hours" })}`
      : plural("en", days, { one: "# day", other: "# days" });
  }
  if (hours > 0) {
    return minutes > 0
      ? `${plural("en", hours, { one: "# hour", other: "# hours" })}, ${plural("en", minutes, { one: "# minute", other: "# minutes" })}`
      : plural("en", hours, { one: "# hour", other: "# hours" });
  }
  return plural("en", Math.max(1, minutes), {
    one: "# minute",
    other: "# minutes",
  });
}

/** Wi-Fi's signal in a word, by its level in dBm. */
export function signalWord(dbm: number) {
  if (dbm >= -50) return "excellent";
  if (dbm >= -60) return "good";
  if (dbm >= -70) return "fair";
  return "weak";
}

export function connectionText(network: NonNullable<HostInfo["network"]>) {
  switch (network.kind) {
    case "wifi":
      return network.signalDbm === null
        ? "Wi-Fi"
        : `Wi-Fi · signal ${signalWord(network.signalDbm)}`;
    case "ethernet":
      return network.speedMbps === null
        ? "Ethernet"
        : `Ethernet · ${
            network.speedMbps >= 1000
              ? `${figures(network.speedMbps / 1000)} Gb/s`
              : `${network.speedMbps} Mb/s`
          }`;
    default:
      return network.interface;
  }
}

/** "4 cores at 1.8 GHz". */
export function processorText(processor: HostInfo["processor"]) {
  const speed =
    processor.mhz === null
      ? null
      : processor.mhz >= 1000
        ? `${figures(processor.mhz / 1000)} GHz`
        : `${processor.mhz} MHz`;
  const cores = `${processor.cores} core${processor.cores === 1 ? "" : "s"}`;
  return speed ? `${cores} at ${speed}` : cores;
}

// Where a Raspberry Pi slows itself down, and where it gets close.
export const hotCelsius = 80;
const warmCelsius = 70;

export function temperatureWord(celsius: number) {
  if (celsius >= hotCelsius) return "too hot";
  if (celsius >= warmCelsius) return "warm";
  return "normal";
}

const temperature = (celsius: number, unit: TemperatureUnit) =>
  formatTemperature(celsius, unit, { whole: true });

/** "18:40", or "1 Nov, 18:40" before the home's today. */
export function lastAtText(clock: HomeClock, iso: string, now = new Date()) {
  const at = new Date(iso);
  const time = clock.timeText(at);
  return clock.date(at) === clock.date(now)
    ? time
    : `${clock.dayText(at)}, ${time}`;
}

// What an app's name is, for the fix of a problem with its data.
type AppNames = (id: string) => string;

/** A problem in a few words, leading its row: "Power supply too weak". */
export function problemTitle(problem: HostProblem, unit: TemperatureUnit) {
  switch (problem.kind) {
    case "power":
      return "Power supply too weak";
    case "storage":
      return `Storage almost full, ${formatBytes(problem.free)} free`;
    case "heat":
      return `Too hot, ${temperature(problem.celsius, unit)}`;
    case "memory":
      return "Short of memory";
    case "service":
      return problem.state === "failed"
        ? `${serviceName(problem.service)} stopped`
        : `${serviceName(problem.service)} isn't running`;
    case "clock":
      return "Clock not synchronised";
    case "memoryLimits":
      return "Memory limits are off";
    case "appData":
      return problem.state === "damaged"
        ? "An app's data is damaged"
        : "An app's data is missing";
  }
}

export function memoryWaitWords(problem: string): string | undefined {
  if (problem.startsWith("Not enough memory")) {
    return "It needs more memory and will keep trying to start. Turning off an app you don't use may help";
  }
}

// What a service's own problem means, and what to do. The manager says
// why it can't start Zigbee's bridge, or that a service the core asked for
// has no memory beside the apps; anything else starts again by itself.
// An adapter of a type the manager can't tell is chosen on the command
// line, which the install guide shows.
function serviceFix(problem: { problem: string | null }) {
  const text = problem.problem ?? "";
  if (text.startsWith("No Zigbee coordinator")) {
    return "No Zigbee adapter is plugged in. Plug it in, and Zigbee starts by itself";
  }
  if (/^The Zigbee coordinator .* is not plugged in/.test(text)) {
    return "The Zigbee adapter it uses isn't plugged in. Plug it in again, and Zigbee starts by itself";
  }
  if (text.startsWith("Several possible Zigbee coordinators")) {
    return "Several Zigbee adapters are plugged in. Unplug the ones it shouldn't use";
  }
  if (text.startsWith("Choose the adapter type")) {
    return `${productName} doesn't recognise this Zigbee adapter's type by itself. The install guide says how to choose it, under “Zigbee does not start”`;
  }
  return memoryWaitWords(text) ?? `${productName} starts it again by itself`;
}

/** What a service that was never set up says on the System page, and what starts it. */
export function notSetUpWords(waiting: ServiceNotSetUp) {
  return {
    title: `${serviceName(waiting.service)} isn't set up`,
    detail: serviceFix(waiting),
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
    app.run?.ownWait === true &&
    notSetUp.some((each) => each.apps.includes(app.id))
  );
}

/**
 * What Add devices says while no app can add any because the home never
 * set up what one needs: what to plug in.
 */
export function addDevicesHint(
  apps: readonly AppInfo[],
  notSetUp: readonly ServiceNotSetUp[] = [],
) {
  return notSetUp.some(
    (each) =>
      each.service === "zigbee2mqtt" &&
      apps.some((app) => isWaitingForSetUp(app, [each])),
  )
    ? "Plug in a Zigbee adapter to add Zigbee devices."
    : undefined;
}

/** What to do about a problem, under its title. */
export function problemFix(
  clock: HomeClock,
  problem: HostProblem,
  appName: AppNames,
  now = new Date(),
) {
  switch (problem.kind) {
    case "power":
      return `Use the official one: too little power can damage ${productName}'s data. Last at ${lastAtText(clock, problem.lastLowAt, now)}`;
    case "storage":
      return `An update needs 1.5 GB free: move ${productName} to a larger card or drive`;
    case "heat":
      return "It has slowed down to cool off. Give it room to breathe, or a case with a fan";
    case "memory":
      return `It's using its storage as memory, so ${productName} may be slow`;
    case "service":
      return serviceFix(problem);
    case "memoryLimits":
      return `An app can use more memory than it should until they're on in ${productName}'s boot settings`;
    case "appData":
      return `${appName(problem.app)} can't start until its data is back`;
    case "clock":
      return `Devices may refuse ${productName}'s certificate until it is: check that ${productName} can reach the internet`;
  }
}

/**
 * A problem as the dashboard's Attention tile says it: the thing above and
 * its state under it, as a device's and an app's tile read, "Storage" over
 * "Almost full". A service that never ran is not running; one that ran and
 * stopped has stopped.
 */
export function problemTile(problem: HostProblem): {
  title: string;
  value: string;
} {
  switch (problem.kind) {
    case "power":
      return { title: "Power", value: "Too weak" };
    case "storage":
      return { title: "Storage", value: "Almost full" };
    case "heat":
      return { title: productName, value: "Too hot" };
    case "memory":
      return { title: "Memory", value: "Low" };
    case "service":
      return {
        title: serviceName(problem.service),
        value: problem.state === "failed" ? "Stopped" : "Not running",
      };
    case "clock":
      return { title: "Clock", value: "Not set" };
    case "memoryLimits":
      return { title: "Memory", value: "Limits off" };
    case "appData":
      return {
        title: "App data",
        value: problem.state === "damaged" ? "Damaged" : "Missing",
      };
  }
}

/** What the verdict says is fine: "Storage, memory, temperature and power are fine". */
export function fineText(host: HostInfo) {
  const checked = [
    host.storage && "storage",
    host.memory && "memory",
    host.processor.celsius !== null && "temperature",
    host.power && "power",
  ].filter((each): each is string => typeof each === "string");
  if (checked.length === 0) return "Nothing needs you";
  const fine = list("en", checked);
  return `${fine[0]!.toUpperCase()}${fine.slice(1)} ${checked.length === 1 ? "is" : "are"} fine`;
}

/** What follows "Everything's running" on System's row: "6.92 GB free · 57°C". */
export function fineDetail(host: HostInfo, unit: TemperatureUnit) {
  return [
    host.storage && `${formatBytes(host.storage.free)} free`,
    host.processor.celsius !== null &&
      temperature(host.processor.celsius, unit),
  ]
    .filter(Boolean)
    .join(" · ");
}
