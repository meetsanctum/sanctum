import { number } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";

// What the activity log says in English around its entries: the home's
// Activity, a device's Activity page and their lists; who did something,
// with the automation and what started it; what a press or a run led to;
// and how runs and apps' actions read. A name in them is a person's, a
// device's, an app's or an automation's, as the household has it. A line
// after who did it ("added by Alex", "with Moods") follows a comma, so it
// starts small.

// What started a run, starting a line or inside one.
const line = (alone: boolean | undefined, start: string, inside: string) =>
  alone ? start : inside;

export const en = {
  // The home's Activity.
  kinds: {
    all: "All",
    devices: "Devices",
    automations: "Automations",
    setup: "Setup",
    system: "System",
  },
  /** The kinds' switch, for a screen reader. */
  show: "Show",
  /** The token of one device's activity, while its name isn't known. */
  oneDevice: "One device",
  showWholeHome: "Show the whole home",
  today: "Today",
  yesterday: "Yesterday",
  didntLoad: "Activity didn't load",
  nothingYet: "Nothing here yet",
  whatShows:
    "What people, automations and devices do shows here: a light turned on, a remote pressed, a room added.",
  /** How far back a list goes, at its end. */
  end: {
    year: "That's the last year.",
    all: "That's the last 30 days of devices and automations, and the last year of setup and the system.",
    kind: "That's the last 30 days. Setup and the system go back a year: choose Setup or System to see them.",
  },
  // A list's rows.
  hideWhatItDid: "Hide what it did",
  showWhatItDid: (count: number) => `Show what it did (${count})`,
  loading: "Loading activity",
  olderDidntLoad: "Older activity didn't load",
  loadingOlder: "Loading older activity",
  showOlder: "Show older",
  // A device's Activity page.
  lastPress: "Last press",
  lastChange: "Last change",
  notPressed: "Not pressed lately",
  notChanged: "Nothing changed it lately",
  itsDidntLoad: "Its activity didn't load",
  showAll: "Show all in Activity",

  // Who did it, on their own.
  who: {
    someoneWhoLeft: "Someone who has left",
    sharedDevice: "A shared device",
    smartSpeaker: "A smart speaker",
    automation: "An automation",
    app: "An app",
    agent: "An AI agent",
    remote: "A remote",
    /** A remote's press: "Office Remote, double press". */
    press: (remote: string, press: string) => `${remote}, ${press}`,
    outside: `Outside ${productName}, at the device or its switch`,
    /** Who did the last change, where nothing names them. */
    someone: "Someone",
  },
  /** Who an AI agent was added by. */
  addedBy: {
    person: (name?: string) => `added by ${name ?? "someone who has left"}`,
    client: (name?: string) => `added by ${name ?? "a shared device"}`,
    speaker: (name?: string) => `added by ${name ?? "a smart speaker"}`,
  },
  /** Who an AI agent acted for: a person, or the device it was asked on. */
  askedBy: {
    person: (name?: string) => `asked by ${name ?? "someone who has left"}`,
    client: (name?: string) => `asked from ${name ?? "a shared device"}`,
    speaker: (name?: string) => `asked from ${name ?? "a smart speaker"}`,
  },
  /** The automation between someone and the change. */
  through: (automation?: string) => `through ${automation ?? "an automation"}`,
  /** The app whose code did it. */
  with: (app: string) => `with ${app}`,

  /**
   * What started an automation's run: inside a line after its name
   * ("Morning, at 7:00"), or alone starting one ("At 7:00").
   */
  trigger: {
    at: (time: string, alone?: boolean) =>
      line(alone, `At ${time}`, `at ${time}`),
    sunrise: {
      at: (alone?: boolean) => line(alone, "At sunrise", "at sunrise"),
      /** "20 min before sunrise". */
      before: (duration: string) => `${duration} before sunrise`,
      after: (duration: string) => `${duration} after sunrise`,
    },
    sunset: {
      at: (alone?: boolean) => line(alone, "At sunset", "at sunset"),
      before: (duration: string) => `${duration} before sunset`,
      after: (duration: string) => `${duration} after sunset`,
    },
    byHand: (alone?: boolean) => line(alone, "Run by hand", "run by hand"),
    press: (alone?: boolean) => line(alone, "At a press", "at a press"),
    motionIn: (place: string, alone?: boolean) =>
      line(alone, `Motion in ${place}`, `motion in ${place}`),
    motion: (alone?: boolean) => line(alone, "After motion", "after motion"),
    /** "no motion in Office for 5 min". */
    noMotionInFor: (place: string, duration: string, alone?: boolean) =>
      line(
        alone,
        `No motion in ${place} for ${duration}`,
        `no motion in ${place} for ${duration}`,
      ),
    noMotionFor: (duration: string, alone?: boolean) =>
      line(alone, `No motion for ${duration}`, `no motion for ${duration}`),
    noMotionIn: (place: string, alone?: boolean) =>
      line(alone, `After no motion in ${place}`, `after no motion in ${place}`),
    noMotion: (alone?: boolean) =>
      line(alone, "After no motion", "after no motion"),
    /** A contact sensor's change, by its name then. */
    opened: (sensor?: string, alone?: boolean) =>
      line(
        alone,
        `After ${sensor ?? "a contact sensor"} opened`,
        `after ${sensor ?? "a contact sensor"} opened`,
      ),
    closed: (sensor?: string, alone?: boolean) =>
      line(
        alone,
        `After ${sensor ?? "a contact sensor"} closed`,
        `after ${sensor ?? "a contact sensor"} closed`,
      ),
    change: (alone?: boolean) =>
      line(alone, "After a change", "after a change"),
  },

  // What a press or a run led to: "Ran Morning, changed 3 devices".
  caused: {
    captured: "Heard while choosing a press, so it did nothing",
    nothingSet: "Nothing is set for it",
    didNothing: "It did nothing",
    /** "Ran Morning and 2 more"; one run is run.ran. */
    ranMore: (automation: string | undefined, more: number) =>
      `Ran ${automation ?? "an automation"} and ${more} more`,
    changed: (what: string) => `Changed ${what}`,
    /** After what it ran. */
    alsoChanged: (what: string) => `changed ${what}`,
    /** "Moods changed Office Light". */
    appsChanged: (apps: string, what: string, _count: number) =>
      `${apps} changed ${what}`,
    appsDidIt: (apps: string) => `${apps} did it`,
    /** What it changed, where nothing names it. */
    aDevice: "a device",
    devices: (count: number) => `${count} devices`,
    /** After what it did, how many commands failed. */
    didntAnswer: (count: number) => `${number("en", count)} didn't answer`,
  },

  // An automation's run.
  run: {
    didntFinish: (automation?: string) =>
      `${automation ?? "an automation"} didn't finish`,
    stoppedWhileItRan: `${productName} stopped while it ran`,
    didntWork: (automation?: string) =>
      `${automation ?? "an automation"} didn't work`,
    someDidntWork: (automation?: string) =>
      `Some of ${automation ?? "an automation"} didn't work`,
    wasStopped: (automation?: string) =>
      `${automation ?? "an automation"} was stopped`,
    ran: (automation?: string) => `Ran ${automation ?? "an automation"}`,
  },

  // An app's action, by its title, and an app's words about one of its
  // devices, "Muted its microphones".
  /** In the home's list, with the device's name: "Kitchen: Mute didn't work". */
  actionDidntWork: (action: string, device?: string) =>
    device ? `${device}: ${action} didn't work` : `${action} didn't work`,
  /**
   * What an app did to a device, in its words, how many times as a
   * slider's steps join, and in the home's list after the device's name,
   * where the app's words, written to start a line, start small.
   */
  done: (done: string, count: number, device?: string) =>
    `${device ? `${device} ${`${done}`.replace(/^./, (first) => first.toLowerCase())}` : done}${count > 1 ? `, ${count} times` : ""}`,
};
