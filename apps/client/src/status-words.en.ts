import { list, number, plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";

// What Settings → System says in English: its verdict and the host's
// problems, Sanctum's facts with Restart and Shut down, the storage with
// Free up space, the memory, the last 24 hours, the network and the screens
// connected now; and the summaries System's row in Settings, Needs
// Attention and the dashboard's Attention tile share. Its cards' titles are
// in Title Case, as Settings' are.

const percent = (value: number) =>
  number("en", value, { style: "unit", unit: "percent" });
const days = (count: number) =>
  plural("en", count, { one: "# day", other: "# days" });
const hours = (count: number) =>
  plural("en", count, { one: "# hour", other: "# hours" });
const minutes = (count: number) =>
  plural("en", count, { one: "# minute", other: "# minutes" });

const updaterAway = `${productName}'s updater isn't answering.`;
const zigbeeStarts = "and Zigbee starts by itself";

export const en = {
  title: "System",
  // The services' names, as the activity log and System show them.
  services: {
    zigbee2mqtt: "Zigbee",
    mosquitto: "Messaging",
    ollama: "Ollama",
    piper: "Piper",
    "speech-to-phrase": "Speech-to-Phrase",
    parakeet: "Parakeet",
  } as Record<string, string>,

  // Sizes and readings.
  /** A size too small to count in kilobytes. */
  underOneKilobyte: "under 1 KB",
  percent,
  /** A day and a time, before the home's today: "1 Nov, 18:40". */
  dayAndTime: (day: string, time: string) => `${day}, ${time}`,
  /** "Raspberry Pi 4 Model B, 8 GB". */
  modelWithMemory: (model: string, memory: string) => `${model}, ${memory}`,
  /** "Debian 13 (trixie), 64-bit". */
  osWithBits: (name: string, bits: number) => `${name}, ${bits}-bit`,
  /** How long the host has run: "4 days, 21 hours". */
  daysAndHours: (dayCount: number, hourCount: number) =>
    `${days(dayCount)}, ${hours(hourCount)}`,
  days,
  /** "2 hours, 12 minutes". */
  hoursAndMinutes: (hourCount: number, minuteCount: number) =>
    `${hours(hourCount)}, ${minutes(minuteCount)}`,
  hours,
  minutes,
  /** Wi-Fi's signal in a word, by its level. */
  signal: {
    excellent: "excellent",
    good: "good",
    fair: "fair",
    weak: "weak",
  },
  wifi: "Wi-Fi",
  /** "Wi-Fi · signal good". */
  wifiWithSignal: (signal: string) => `Wi-Fi · signal ${signal}`,
  ethernet: "Ethernet",
  /** "Ethernet · 1 Gb/s". */
  ethernetAt: (speed: string) => `Ethernet · ${speed}`,
  gigabits: (figure: string) => `${figure} Gb/s`,
  megabits: (figure: string) => `${figure} Mb/s`,
  /** "4 cores". */
  cores: (count: number) =>
    plural("en", count, { one: "# core", other: "# cores" }),
  /** "4 cores at 1.8 GHz". */
  coresAt: (cores: string, speed: string) => `${cores} at ${speed}`,
  /** How warm the processor runs, after its temperature. */
  temperature: { hot: "too hot", warm: "warm", normal: "normal" },

  // The host's problems, each in a few words leading its row.
  problems: {
    power: "Power supply too weak",
    /** "Storage almost full, 800 MB free". */
    storage: (free: string) => `Storage almost full, ${free} free`,
    /** "Too hot, 83°C". */
    heat: (temperature: string) => `Too hot, ${temperature}`,
    memory: "Short of memory",
    /** A service that ran and stopped: "Zigbee stopped". */
    serviceStopped: (service: string) => `${service} stopped`,
    /** A service that couldn't start: "Zigbee isn't running". */
    serviceNotRunning: (service: string) => `${service} isn't running`,
    clock: "Clock not synchronised",
    memoryLimits: "Memory limits are off",
    appDataDamaged: "An app's data is damaged",
    appDataMissing: "An app's data is missing",
  },
  // What to do about each, under its title.
  fixes: {
    /** With when the power was last too weak. */
    power: (lastAt: string) =>
      `Use the official one: too little power can damage ${productName}'s data. Last at ${lastAt}`,
    storage: `An update needs 1.5 GB free: move ${productName} to a larger card or drive`,
    heat: "It has slowed down to cool off. Give it room to breathe, or a case with a fan",
    memory: `It's using its storage as memory, so ${productName} may be slow`,
    memoryLimits: `An app can use more memory than it should until they're on in ${productName}'s boot settings`,
    /** "Moods can't start until its data is back". */
    appData: (app: string) => `${app} can't start until its data is back`,
    clock: `Devices may refuse ${productName}'s certificate until it is: check that ${productName} can reach the internet`,
  },
  // What a service's own problem means, and what to do.
  serviceFixes: {
    noZigbeeAdapter: `No Zigbee adapter is plugged in. Plug it in, ${zigbeeStarts}`,
    zigbeeAdapterUnplugged: `The Zigbee adapter it uses isn't plugged in. Plug it in again, ${zigbeeStarts}`,
    severalZigbeeAdapters:
      "Several Zigbee adapters are plugged in. Open Zigbee and choose one under Zigbee adapter",
    zigbeeAdapterType: `${productName} doesn't recognise this Zigbee adapter's type by itself. Open Zigbee and choose the adapter type under Zigbee adapter`,
    needsMemory:
      "It needs more memory and will keep trying to start. Turning off an app you don't use may help",
    startsAgain: `${productName} starts it again by itself`,
  },
  /** A service the home never set up: "Zigbee isn't set up". */
  notSetUp: (service: string) => `${service} isn't set up`,
  /** What Add devices says while Zigbee waits for an adapter. */
  plugInZigbee: "Plug in a Zigbee adapter to add Zigbee devices.",
  // A problem as the dashboard's Attention tile says it: the thing, and its
  // state under it.
  tiles: {
    power: "Power",
    tooWeak: "Too weak",
    storage: "Storage",
    almostFull: "Almost full",
    tooHot: "Too hot",
    memory: "Memory",
    low: "Low",
    stopped: "Stopped",
    notRunning: "Not running",
    clock: "Clock",
    notSet: "Not set",
    limitsOff: "Limits off",
    appData: "App data",
    damaged: "Damaged",
    missing: "Missing",
  },
  /**
   * What the verdict says is fine, of what could be checked:
   * "Storage, memory, temperature and power are fine".
   */
  fine: (
    storage: boolean,
    memory: boolean,
    temperature: boolean,
    power: boolean,
  ) => {
    const checked = [
      storage && "storage",
      memory && "memory",
      temperature && "temperature",
      power && "power",
    ].filter((each): each is string => typeof each === "string");
    const leading: Record<string, string> = {
      storage: "Storage",
      memory: "Memory",
      temperature: "Temperature",
      power: "Power",
    };
    const [first, ...rest] = checked;
    if (!first) return "Nothing needs you";
    return `${list("en", [leading[first]!, ...rest])} ${rest.length === 0 ? "is" : "are"} fine`;
  },
  /** What follows "Everything's running" on System's row: "6.92 GB free". */
  free: (size: string) => `${size} free`,

  // The summary on System's row, Needs Attention and the verdict.
  checking: "Checking…",
  cantCheck: "Can't check right now",
  everythingRunning: "Everything's running",
  /** After the first problem: "and 2 more". */
  andMore: (count: number) => `and ${count} more`,
  // The summary, as a screen reader hears it after the row's name.
  spoken: {
    checking: "checking",
    cantCheck: "can't check right now",
    running: "everything's running",
  },
  /** Sanctum's row in Needs Attention, for a screen reader. */
  attentionRow: (summary: string) => `${productName}: ${summary}. Opens System`,
  updaterAway: `${updaterAway} It's usually back within a minute, and this fills in by itself`,
  couldntRead: "Couldn't read the status. It checks again by itself",

  // Sanctum's facts.
  model: "Model",
  processor: "Processor",
  operatingSystem: "Operating system",
  runningFor: "Running for",
  powerSupply: "Power supply",
  tooWeakNow: "Too weak right now",
  /** The power supply, too weak lately: "Too weak · last at 18:40". */
  tooWeakLately: (lastAt: string) => `Too weak · last at ${lastAt}`,
  enoughPower: "Enough power",

  // Restart and Shut down.
  power: {
    restart: {
      title: `Restart ${productName}?`,
      text: "It's away for about 2 minutes, then comes back by itself. Lights stay as they are, but remotes, motion and schedules wait until it's back.",
      button: "Restart",
      failed: `${productName} didn't restart`,
    },
    shutdown: {
      title: `Shut down ${productName}?`,
      text: "Remotes, motion and schedules stop, and no screen can reach your home until it's on again. To start it, unplug its power and plug it back in.",
      button: "Shut down",
      failed: `${productName} didn't shut down`,
    },
    waitForUpdate: "Restart and Shut down wait until the update has finished",
    busy: "An update or another change is under way. Try again once it has finished.",
    updaterAway: `${updaterAway} Try again in a minute.`,
    noAnswer: `${productName} didn't answer. Check that it's on, then try again.`,
  },
  cancel: "Cancel",

  // Storage and Memory.
  storage: "Storage",
  memory: "Memory",
  devBuilds: "Dev builds",
  homesData: "Home's data",
  system: "System",
  swapInUse: "Swap in use",
  /** A card's hint: "1.35 GB of 15.1 GB used". */
  used: (used: string, total: string) => `${used} of ${total} used`,
  /** The storage bar, for a screen reader, with its hint and its parts. */
  storageBar: (hint: string, parts: string) => `Storage, ${hint}: ${parts}`,
  /** The memory bar, for a screen reader. */
  memoryBar: (hint: string, parts: string) => `Memory, ${hint}: ${parts}`,
  /** The memory bar, while swap is in use. */
  memoryBarWithSwap: (hint: string, parts: string, swap: string) =>
    `Memory, ${hint}: ${parts}. Swap ${swap} in use`,

  // Free up space.
  freeUp: {
    button: "Free up space",
    /** The dialog's title: "Free up about 1.35 GB?". */
    title: (size: string) => `Free up about ${size}?`,
    /** What goes, in a list: "11 dev builds". */
    devBuilds: (count: number) =>
      plural("en", count, { one: "a dev build", other: "# dev builds" }),
    /** "an old version of Zigbee". */
    oldVersions: (count: number, of: string) =>
      plural("en", count, {
        one: `an old version of ${of}`,
        other: `# old versions of ${of}`,
      }),
    /**
     * What stays, by version: the one running, the one before it unless
     * it's the same, and on the dev channel the newest unless it's either.
     */
    keeps: (running: string, before: string | null, newest: string | null) => {
      const kept = [
        `${running}, which is running`,
        ...(before ? [`${before} before it, to go back to`] : []),
        ...(newest ? [`${newest}, the newest, to update to`] : []),
      ];
      // Each says something with a comma, so the last comes after one too.
      return `Keeps ${
        kept.length === 1
          ? kept[0]
          : `${kept.slice(0, -1).join(", ")}, and ${kept.at(-1)}`
      }.`;
    },
    /** The dialog's text: what goes, then what stays. */
    removes: (goes: string, keeps: string) => `Removes ${goes}. ${keeps}`,
    // What's left once there's nothing to free, after freeing and on the row.
    kept: {
      rest: "The rest is kept to go back to",
      newest:
        "Only the version running, the one before and the newest are kept",
      before: "Only this version and the one before are kept",
    },
    nothing: {
      rest: "Nothing to free up: the rest is kept to go back to",
      newest:
        "Nothing to free up: only the version running, the one before and the newest are kept",
      before:
        "Nothing to free up: only this version and the one before are kept",
    },
    busy: "An update or another change is under way. Try again once it has finished",
    updaterAway: `${updaterAway} Try again in a minute`,
    noAnswer: `${productName} didn't answer. Try again in a moment`,
    freed: "Freed up space",
    /** "Freed 1.35 GB". */
    freedSize: (size: string) => `Freed ${size}`,
    counting: "Counting what can go…",
    cantCount: "Can't count them right now",
    freeing: "Freeing up space…",
    /** "About 1.35 GB to free: 11 dev builds". */
    toFree: (size: string, goes: string) => `About ${size} to free: ${goes}`,
    failed: "Couldn't free up space",
    oldVersionsRow: "Old versions",
  },

  // The last 24 hours.
  lastDay: "Last 24 Hours",
  memoryInUse: "Memory in use",
  processorInUse: "Processor in use",
  temperatureName: "Temperature",
  /** What a reading is now, heading its chart: "3% now". */
  now: (value: string) => `${value} now`,
  /** A temperature now, and how warm that is: "57°C now · normal". */
  nowJudged: (value: string, judged: string) => `${value} now · ${judged}`,
  notKnown: "Not known right now",
  showsAgain: `Shows again once ${productName}'s updater answers`,
  nothingRead: "Nothing read yet",
  /** The temperature's chart, for a screen reader, when it ran too hot. */
  tooHotFrom: (from: string, to: string) =>
    `Temperature over the last 24 hours. Too hot from ${from} to ${to}.`,

  // The network.
  network: "Network",
  connection: "Connection",
  nameOnNetwork: "Name on the network",
  ipAddress: "IP address",
  clock: "Clock",
  synchronised: "Synchronised",
  notSynchronised: "Not synchronised",

  // The screens connected now.
  connectedNow: "Connected Now",
  /** The card's hint: "2 of 3 linked devices". */
  connectedOf: (connected: number, linked: number) =>
    `${number("en", connected)} of ${plural("en", linked, { one: "# linked device", other: "# linked devices" })}`,
  shared: "Shared",
  personal: "Personal",
  thisDevice: "this device",
  /** How long a screen has been connected: "since 18:40". */
  since: (at: string) => `since ${at}`,
};
