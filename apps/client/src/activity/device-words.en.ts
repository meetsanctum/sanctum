import { productName } from "../brand";

// What the activity log says of devices in English: the commands people,
// automations and apps sent them and how those ended, what remotes' presses
// and smart speakers' requests did, what devices did themselves, what the
// household changed about them, and a device's last change. A title without
// a device's name is its own list's; in the home's list the device's name
// starts it. A name in them is a device's, a room's, a dashboard's or an
// app's, as the household has it.

// "an air purifier", "a fan": the article a noun takes by its first sound,
// which for these nouns is their first letter.
const article = (noun: string) => (/^[aeiou]/i.test(noun) ? "an" : "a");

const about = (device: string | undefined, alone: string, named: string) =>
  device === undefined ? alone : `${device} ${named}`;

/** How a command that didn't work ended: its device didn't answer, it was refused, or it failed. */
export type Failure = "noAnswer" | "refused" | "failed";

// A command that didn't work, by what it didn't do: "Didn't turn off".
const failed = (verb: string) => (how: Failure, device?: string) =>
  how === "noAnswer"
    ? about(
        device,
        `Didn't ${verb}: it didn't answer`,
        `didn't ${verb}: it didn't answer`,
      )
    : how === "refused"
      ? about(device, `Couldn't ${verb}`, `couldn't ${verb}`)
      : about(device, `Didn't ${verb}`, `didn't ${verb}`);

const times = (count: number) => (count > 1 ? `, ${count} times` : "");
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export const en = {
  /** The device a title is about in the home's list, where nothing names it. */
  aDevice: "A device",
  aMotionSensor: "A motion sensor",

  // What a command asked for: "Turned on at 40%, warm white".
  look: {
    percent: (percent: number) => `${percent}%`,
    warmWhite: "warm white",
    coolWhite: "cool white",
    white: "white",
    colour: "a colour",
  },
  turnedOn: (device?: string) => about(device, "Turned on", "turned on"),
  turnedOff: (device?: string) => about(device, "Turned off", "turned off"),
  turnedOnAt: (look: string, device?: string) =>
    about(device, `Turned on at ${look}`, `turned on at ${look}`),
  setTo: (look: string, device?: string) =>
    about(device, `Set to ${look}`, `set to ${look}`),
  /** A thermostat turned on at a target: "Turned on, heating to 21°". */
  heatsTo: (target: string, device?: string) =>
    about(
      device,
      `Turned on, heating to ${target}`,
      `turned on, heating to ${target}`,
    ),
  /** A thermostat that does more than heat set to heat at a target. */
  heatsAt: (target: string, device?: string) =>
    about(device, `Set to heat at ${target}`, `set to heat at ${target}`),
  /** A thermostat set to cool, with its target where it was given. */
  coolsAt: (target: string, device?: string) =>
    about(device, `Set to cool at ${target}`, `set to cool at ${target}`),
  /** A thermostat set to keep a range: "Set to keep 20 – 24°". */
  keeps: (range: string, device?: string) =>
    about(device, `Set to keep ${range}`, `set to keep ${range}`),
  /** A thermostat set to auto with one of its targets: "Set to auto at 19°". */
  autoAt: (target: string, device?: string) =>
    about(device, `Set to auto at ${target}`, `set to auto at ${target}`),
  /** A thermostat switched to a mode, at the targets it held. */
  setToMode: (mode: "heat" | "cool" | "auto", device?: string) =>
    about(device, `Set to ${mode}`, `set to ${mode}`),
  changed: (device?: string) => about(device, "Changed", "changed"),
  /** A remote's hold moving a light's brightness. */
  brightenedWhileHeld: (device?: string) =>
    about(device, "Brightened while held", "brightened while held"),
  dimmedWhileHeld: (device?: string) =>
    about(device, "Dimmed while held", "dimmed while held"),
  stopped: (device?: string) => about(device, "Stopped", "stopped"),
  /** A smart speaker's microphones. */
  mutedMicrophones: (device?: string) =>
    about(device, "Muted its microphones", "muted its microphones"),
  unmutedMicrophones: (device?: string) =>
    about(device, "Turned on its microphones", "turned on its microphones"),
  /** Commands joined as a slider's steps join. */
  adjusted: (count: number, device?: string) =>
    about(device, `Adjusted ${count} times`, `adjusted ${count} times`),
  adjustedFrom: (count: number, from: number, to: number, device?: string) =>
    about(
      device,
      `Adjusted ${count} times, ${from}% to ${to}%`,
      `adjusted ${count} times, ${from}% to ${to}%`,
    ),
  /** A command its device didn't confirm in time, sent again. */
  sentAgain: "Sent again",
  /** A command that didn't work, by what it asked. */
  didnt: {
    turnOn: failed("turn on"),
    turnOff: failed("turn off"),
    change: failed("change"),
    brighten: failed("brighten"),
    dim: failed("dim"),
    stop: failed("stop"),
    /** A thermostat's target. */
    setTo: (target: string, how: Failure, device?: string) =>
      failed(`set to ${target}`)(how, device),
    heatTo: (target: string, how: Failure, device?: string) =>
      failed(`heat to ${target}`)(how, device),
    coolTo: (target: string, how: Failure, device?: string) =>
      failed(`cool to ${target}`)(how, device),
    keep: (range: string, how: Failure, device?: string) =>
      failed(`keep ${range}`)(how, device),
    autoAt: (target: string, how: Failure, device?: string) =>
      failed(`switch to auto at ${target}`)(how, device),
    switchTo: (mode: "heat" | "cool" | "auto", how: Failure, device?: string) =>
      failed(`switch to ${mode}`)(how, device),
    mute: failed("mute its microphones"),
    unmute: failed("turn on its microphones"),
    motionSettings: failed("change its motion settings"),
    sensitivity: (level: string, how: Failure, device?: string) =>
      failed(`set its sensitivity to ${level}`)(how, device),
    clearAfter: failed("change when it says no motion"),
    startBlinking: failed("start blinking on motion"),
    stopBlinking: failed("stop blinking on motion"),
  },
  /** A motion sensor's settings someone changed. */
  motion: {
    settingsChanged: (device?: string) =>
      device
        ? `${device}'s motion settings changed`
        : "Motion settings changed",
    sensitivity: (level: string, device?: string) =>
      device
        ? `${device}'s sensitivity set to ${level}`
        : `Sensitivity set to ${level}`,
    /** "Says no motion after 2 minutes". */
    clearAfter: (after: string, device?: string) =>
      about(
        device,
        `Says no motion after ${after}`,
        `says no motion after ${after}`,
      ),
    blinks: (device?: string) =>
      about(device, "Blinks on motion", "blinks on motion"),
    noLongerBlinks: (device?: string) =>
      about(device, "No longer blinks on motion", "no longer blinks on motion"),
  },

  /** A remote's press in its own list: "Double press, 3 times". */
  pressed: (press: string, count: number) => `${press}${times(count)}`,
  /** In the home's list: "Double press on Office Remote". */
  pressedOn: (press: string, count: number, remote?: string) =>
    `${press} on ${remote ?? "a remote"}${times(count)}`,
  /** A smart speaker's announcement, by its words. */
  said: (text: string, device?: string) =>
    about(device, `Said “${text}”`, `said “${text}”`),
  couldntSay: (text: string, device?: string) =>
    about(device, `Couldn't say “${text}”`, `couldn't say “${text}”`),
  // What someone asked a smart speaker, never the words, and how long each
  // step took: "Listened 2.1 s, answered in 0.8 s, played 3.0 s".
  request: {
    notUnderstood: (device?: string) =>
      about(
        device,
        "Heard something it didn't understand",
        "heard something it didn't understand",
      ),
    answered: (device?: string) =>
      about(device, "Answered a request", "answered a request"),
    stoppedForNewer: (device?: string) =>
      about(
        device,
        "Stopped a request for a newer one",
        "stopped a request for a newer one",
      ),
    couldntAnswer: (device?: string) =>
      about(device, "Couldn't answer a request", "couldn't answer a request"),
    declined: (device?: string) =>
      about(device, "Declined a voice request", "declined a voice request"),
    listened: (ms: number) => `Listened ${seconds(ms)}`,
    answeredAfter: (ms: number) => `answered after ${seconds(ms)}`,
    answeredIn: (ms: number) => `answered in ${seconds(ms)}`,
    played: (ms: number) => `played ${seconds(ms)}`,
  },
  /** Why a smart speaker was told no. */
  declinedWhy: {
    assistantOff: "The Assistant is off",
    noSentences: "The Assistant doesn't understand the home's language yet",
    noSpeechToText: "Speech recognition isn't ready",
    limited: "It had too many requests in the last minute",
    other: "It couldn't listen just then",
  },

  // What a device did itself.
  wentOffline: (device?: string) =>
    about(device, "Went offline", "went offline"),
  stoppedAnswering: "It stopped answering",
  backOnline: (device?: string) => about(device, "Back online", "back online"),
  answersAgain: "It answers again",
  /** A washing machine, a dryer or a dishwasher that finished its programme. */
  finished: (device?: string) => about(device, "Finished", "finished"),
  /** How long it ran: "Ran for 42 min", "Ran for 1 h 12 min". */
  ranFor: (minutes: number) =>
    minutes < 60
      ? `Ran for ${minutes} min`
      : `Ran for ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`,
  /** A device that left its network, by the driver's app that said so. */
  left: (network?: string, device?: string) =>
    network
      ? about(
          device,
          `Left the ${network} network`,
          `left the ${network} network`,
        )
      : about(device, "Left its network", "left its network"),
  leftWhy: "Its network no longer has it, as after a reset",
  wentQuiet: (device?: string) => about(device, "Went quiet", "went quiet"),
  notHeardFrom: "Not heard from",
  /** With its charge when it was last heard from. */
  notHeardFromAt: (battery: number) => `Not heard from, last at ${battery}%`,
  lowBattery: (device?: string) =>
    about(device, "Has a low battery", "has a low battery"),
  replaceSoon: "Replace it soon",
  replaceSoonAt: (battery: number) => `${battery}%: replace it soon`,
  newBattery: (device?: string) =>
    about(device, "Has a new battery", "has a new battery"),
  /** "80%, up from 5%". */
  newBatteryFrom: (battery: string, was: string) =>
    `${battery}%, up from ${was}%`,
  joined: (device?: string) => about(device, "Joined", "joined"),

  // What the household changed about it.
  movedTo: (room?: string, device?: string) =>
    about(
      device,
      `Moved to ${room ?? "another room"}`,
      `moved to ${room ?? "another room"}`,
    ),
  takenOut: (device?: string) =>
    about(device, "Taken out of its room", "taken out of its room"),
  /** What the household shows it as, by its type's noun. */
  shownAs: (noun?: string, device?: string) =>
    noun
      ? about(
          device,
          `Shown as ${article(noun)} ${noun}`,
          `shown as ${article(noun)} ${noun}`,
        )
      : about(device, "Shown as another type", "shown as another type"),
  /** Whether its readings count for its room's summaries, as just set. */
  inRoomSummaries: (included: boolean, device?: string) =>
    included
      ? about(
          device,
          "Included in room summaries",
          "included in room summaries",
        )
      : about(
          device,
          "Left out of room summaries",
          "left out of room summaries",
        ),
  /** By its new name, in either list. */
  renamed: (name?: string) => (name ? `Renamed ${name}` : "Renamed"),
  /** A machine's Running and finished settings, changed from its menu. */
  cycleSettings: (device?: string) =>
    device === undefined
      ? "Changed Running and finished"
      : `Changed Running and finished for ${device}`,
  removed: (device?: string) => about(device, "Removed", "removed"),
  couldntRemove: (device?: string) =>
    about(device, "Couldn't be removed", "couldn't be removed"),
  /** Its driver's words for what's wrong follow. */
  hasProblem: (device?: string) =>
    about(device, "Has a problem", "has a problem"),
  repaired: (device?: string) => about(device, "Repaired", "repaired"),
  couldntRepair: (device?: string) =>
    about(device, "Couldn't be repaired", "couldn't be repaired"),
  added: (device?: string) => about(device, "Added", "added"),
  couldntAdd: (device?: string) =>
    about(device, "Couldn't be added", "couldn't be added"),
  /** A dashboard by its name then. */
  addedTo: (dashboard?: string, device?: string) =>
    about(
      device,
      `Added to ${dashboard ?? "Home"}`,
      `added to ${dashboard ?? "Home"}`,
    ),
  removedFrom: (dashboard?: string, device?: string) =>
    about(
      device,
      `Removed from ${dashboard ?? "Home"}`,
      `removed from ${dashboard ?? "Home"}`,
    ),
  checkedFirmware: (device?: string) =>
    about(device, "Checked for new firmware", "checked for new firmware"),
  firmwareStarted: (device?: string) =>
    about(device, "Firmware update started", "firmware update started"),
  firmwareCouldntStart: (device?: string) =>
    about(
      device,
      "Firmware update couldn't start",
      "firmware update couldn't start",
    ),
  firmwareStopped: (device?: string) =>
    about(device, "Firmware update stopped", "firmware update stopped"),
  checkedConnection: (device?: string) =>
    about(device, "Checked its connection", "checked its connection"),
  checkedNoAnswer: (device?: string) =>
    about(
      device,
      "Checked its connection: it didn't answer",
      "checked its connection: it didn't answer",
    ),
  couldntBlink: (device?: string) =>
    about(device, "Couldn't blink", "couldn't blink"),
  historyKept: (device?: string) =>
    about(device, "History kept again", "history kept again"),
  historyNotKept: (device?: string) =>
    about(device, "History no longer kept", "history no longer kept"),

  // The last change a device's Activity page starts with, by who did it.
  last: {
    /** "Double press at 21:52". */
    pressAt: (press: string, at: string) => `${press} at ${at}`,
    /** An app's words, written to start a line, after who: "Alex muted its microphones at 21:52". */
    did: (who: string, done: string, at: string) =>
      `${who} ${`${done}`.replace(/^./, (first) => first.toLowerCase())} at ${at}`,
    switchedOn: (at: string) => `Switched on outside ${productName} at ${at}`,
    switchedOff: (at: string) => `Switched off outside ${productName} at ${at}`,
    adjusted: (who: string, at: string) => `${who} adjusted it at ${at}`,
    turnedOn: (who: string, at: string) => `${who} turned it on at ${at}`,
    turnedOff: (who: string, at: string) => `${who} turned it off at ${at}`,
    setTo: (who: string, percent: number, at: string) =>
      `${who} set it to ${percent}% at ${at}`,
    changed: (who: string, at: string) => `${who} changed it at ${at}`,
  },
};
