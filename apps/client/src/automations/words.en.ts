import { number, plural } from "@meetsanctum/app-sdk/words";

import { en as appState } from "../app-state-words.en";
import { productName } from "../brand";

// What Automations says in English: its list, an automation's page and its
// history, the editor with Add and the fields' controls, the words values
// read as in a piece's sentence, and the lines for a workflow's problems.
// Pieces' sentences, cards, presets and field titles come from the core in
// the screen's language; a name in them is one the household typed.

/** A day said from today, as it reads first in a sentence and inside one. */
export type SaidDay = { first: string; inside: string };

// A name as its own: "Movie's", "Lights'".
const possessive = (name: string) =>
  /s$/.test(name) ? `${name}'` : `${name}'s`;

const quoted = (title: string) => `“${title}”`;

export const en = {
  automations: "Automations",
  automation: "Automation",
  newAutomation: "New automation",
  editAutomation: "Edit automation",
  /**
   * The groups the list puts automations under, by what starts them. The
   * core names its own groups in English, by these words.
   */
  groups: {
    time: "Time",
    sun: "Sunrise and sunset",
    motion: "Motion",
    byHand: "By hand",
    devices: "Devices",
    other: "Other",
  },
  /** Add's group of the core's pieces that are in no other. */
  more: "More",
  sections: { trigger: "When", condition: "And", step: "Then" },
  /** Between two steps, which run in order. */
  then: "then",
  run: "Run",
  runNamed: (name: string) => `Run ${name}`,
  runningNow: "Running…",
  edit: "Edit",
  gone: "That automation is gone. It may have been deleted elsewhere.",

  // The list.
  notLoaded: "Automations didn't load",
  loading: "Loading automations",
  noneYet: "No automations yet",
  intro:
    "An automation does things for you: at a time, at sunrise or sunset, or when a device changes. It can also be one button that does several things at once. Make one with New automation; it reads like these:",
  examples: [
    "At sunset, turn on the lights in a room",
    "At 07:00 on weekdays, run a mood",
    "By hand: turn off every light in the home",
  ],
  /** For a screen reader, the home's next run. */
  nextAt: (name: string, time: string) => `Next: ${name} at ${time}`,
  noTrigger: "No trigger",
  cantRunUntilChanged: "Can't run until it's changed",
  /** What it does, its steps' sentences in order: "Turn off the lights, then run Focus". */
  andThen: (before: string, start: string, rest = "") =>
    `${before}, then ${`${start}${rest}`.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase())}`,

  // When it ran and runs: statuses, days and a run's headline.
  day: {
    today: "today",
    yesterday: "yesterday",
    tomorrow: "tomorrow",
    last: (weekday: string) => `last ${weekday}`,
    next: (weekday: string) => `next ${weekday}`,
  },
  dayFirst: {
    today: "Today",
    yesterday: "Yesterday",
    tomorrow: "Tomorrow",
    last: (weekday: string) => `Last ${weekday}`,
    next: (weekday: string) => `Next ${weekday}`,
  },
  /** A run's moment: "Today at 07:30". */
  moment: (day: SaidDay, time: string) => `${day.first} at ${time}`,
  status: {
    ran: "Ran",
    failed: "Failed",
    skipped: "Skipped",
    stopped: "Stopped",
    running: "Running",
    waiting: "Waiting to run",
    off: "Off",
  },
  /** How its latest run went, on the day it ran: "Failed yesterday". */
  statusOn: {
    ran: (day: SaidDay) => `Ran ${day.inside}`,
    failed: (day: SaidDay) => `Failed ${day.inside}`,
    skipped: (day: SaidDay) => `Skipped ${day.inside}`,
    stopped: (day: SaidDay) => `Stopped ${day.inside}`,
  },
  /** The home's next run, in the list. */
  nextAtTime: (time: string) => `Next at ${time}`,
  laterToday: "Later today",
  /** Why a run was skipped or stopped, by the reason the core gives. */
  runReasons: {
    conditions: "Skipped: a condition wasn't met",
    busy: "Skipped: it was still running",
    missed: `Skipped: ${productName} wasn't running then`,
    broken: "Skipped: it couldn't run",
    unreached: "Skipped: no step was reached",
    restarted: "Stopped: it started again",
    changed: "Stopped: it was changed",
  },
  stepsFailed: (failed: number, steps: number) =>
    `${failed} of ${steps} steps failed`,
  itFailed: "It failed",
  /** Before the avatar and name of the person who ran it. */
  runBy: "Run by",
  runByHand: "Run by hand",
  runOn: (device: string) => `Run on ${device}`,

  // An automation's page.
  nextOnceChanged: "Next: once it's changed",
  nextOnceRunsAgain: "Next: once it can run again",
  next: (moment: string) => `Next: ${moment}`,
  keptBy: (app: string) =>
    `${app} keeps this automation, so it's changed in ${app}.`,
  cantRunUntilItsChanged: "It can't run until it's changed",
  /** Why it can't run and how to fix it, for one problem. */
  oneProblem: (problem: string, fix: string) => `${problem}. ${fix}`,
  problems: (count: number, fix: string) =>
    `${plural("en", count, { one: "# card needs changing.", other: "# cards need changing." })} ${fix}`,
  changeIn: (app: string) => `Change it in ${app}.`,
  editToFix: "Edit it to fix it.",
  openSettingsOf: (app: string) => `Open ${app} settings`,
  runsNotLoaded: (name: string) => `${possessive(name)} runs didn't load`,
  runsOnItsOwn: "Runs on its own",
  notTurnedOn: "“Runs on its own” wasn't turned on",
  notTurnedOff: "“Runs on its own” wasn't turned off",
  history: "History",
  loadingRuns: "Loading its runs…",
  notRunYet: "It hasn't run yet.",
  runsKept: "The latest 50 runs are kept.",
  /** How each of a run's steps went. */
  step: {
    done: "Done",
    failed: "Failed",
    notReached: "Not reached",
    stopped: "Stopped",
    running: "Running",
    passed: "Passed",
    notMet: "Not met",
    skipped: "Skipped",
  },
  didntRun: (name: string) => `${name} didn't run`,
  notConfirmed: (name: string) => `Couldn't confirm that ${name} ran`,
  checkHistory: "Check History before running it again.",

  // An app that keeps it from running.
  blocked: {
    paused: (app: string) => `Can't run while ${app} is paused`,
    off: (app: string) => `Can't run while ${app} is off`,
    notRunning: (app: string) => `Can't run while ${app} isn't running`,
    without: (permissions: string) => `Can't run without ${permissions}`,
    untilChanged: (app: string) => `Can't run until ${app} changes it`,
  },
  /** A permission's title, quoted in a list of those it lacks. */
  quoted,
  blockedTitle: {
    paused: (app: string) => `It can't run while ${app} is paused`,
    off: (app: string) => `It can't run while ${app} is off`,
    notRunning: (app: string) => `It can't run while ${app} isn't running`,
    without: (permissions: string) => `It can't run without ${permissions}`,
    cantRun: "It can't run",
  },
  blockedDetail: {
    paused: (app: string, permission: string) =>
      `${app} needs ${quoted(permission)}. Turn it back on in ${app} settings.`,
    pausedOff: (app: string) =>
      `${app} needs a permission that's off. Turn it back on in ${app} settings.`,
    stopped: (app: string) =>
      `${app} starts again when ${productName} restarts.`,
    off: (app: string) => `Turn it back on in ${app} settings.`,
    failed: (app: string) =>
      `${app} ${appState.givenUpInline}. Restart it in ${app} settings.`,
    down: (app: string) =>
      `${app} starts again by itself, and this can run once it has.`,
    needsOne: (app: string) =>
      `${app} needs it for this automation. Turn it on in ${app} settings.`,
    needsMore: (app: string) =>
      `${app} needs them for this automation. Turn them on in ${app} settings.`,
    lacksOne: (app: string) =>
      `${app} keeps it, and no longer has that permission. Turn it back on in ${app} settings.`,
    lacksMore: (app: string) =>
      `${app} keeps it, and no longer has them. Turn them back on in ${app} settings.`,
    /** Why the core suspended it, as a problem's line. */
    suspended: (problem: string, app: string) =>
      `${problem}. Change it in ${app}.`,
  },

  // The editor.
  hints: {
    trigger: "what starts it",
    condition: "only if these are true · optional",
    step: "what it does, in order",
  },
  add: {
    trigger: "Add a trigger",
    condition: "Add a condition",
    step: "Add a step",
  },
  runModes: {
    single: "Skip the new run",
    restart: "Stop it and start again",
    queued: "Run it after this one",
    parallel: "Run both at once",
  },
  addTriggerAndStep: "Add a trigger and a step to save",
  addTrigger: "Add a trigger to save",
  addStep: "Add a step to save",
  fillIn: (cards: number) =>
    plural("en", cards, {
      one: "Fill in # card to save",
      other: "Fill in # cards to save",
    }),
  notSaved: (name: string) => `${name} wasn't saved`,
  notAdded: (name: string) => `Couldn't add ${name}`,
  saving: "Saving…",
  keptThere: (app: string) =>
    `${app} keeps this automation, so it's changed there.`,
  madeAnotherWay:
    "This automation was made another way, so it can be read here but not changed.",
  namedAfter: "Named after what it does, until you name it",
  trySteps: "Try the steps",
  notInThisVersion: "Not available in this version",
  ifStartsAgain: "If it starts again while it's still running",
  deleteAutomation: "Delete automation",
  allOptions: "All options",
  allOptionsDetail:
    "Every value this card can have, those its sentence leaves out too.",
  deleteNamed: (name: string) => `Delete ${name}?`,
  deleteDetail:
    "It stops running, and its history goes with it. This can't be undone.",
  notDeleted: (name: string) => `${name} wasn't deleted`,
  discard: "Discard your changes?",
  discardDetail: "What you changed here isn't saved yet.",
  keepEditing: "Keep editing",
  discardChanges: "Discard changes",
  pieceGone: (piece: string) => `${piece} is gone`,
  moveUp: "Move up",
  moveDown: "Move down",
  remove: "Remove",
  invalidWorkflow: "It can't be saved as it is. Check the cards marked here.",

  // Add's chooser.
  chooser: {
    trigger: "What starts it? Pick one; you fill in the rest on its card.",
    condition: "It runs only while this is true.",
    step: "What should it do?",
  },
  search: {
    trigger: "Search triggers",
    condition: "Search conditions",
    step: "Search steps",
  },
  nothingMatches: (query: string) => `Nothing matches “${query}”.`,

  // The fields' controls.
  days: "Days",
  when: "When",
  before: "Before",
  after: "After",
  minutesBefore: "minutes before",
  minutesAfter: "minutes after",
  minutes: "Minutes",
  level: "Level",
  lightLevel: "Light level",
  /** The unit beside a number of minutes typed. */
  minutesUnit: "minutes",
  /** The usual values offered for a number, by its field's title. */
  usual: (label: string) =>
    `Usual ${`${label}`.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase())}`,
  levelNow: (name: string, level: string) => `${name} is at ${level} now`,
  readsNow: (name: string, level: string) => `${name} reads ${level} now`,
  /** A temperature step's − and +, by the temperature each sets. */
  lowerTo: (temperature: string) => `Lower to ${temperature}`,
  raiseTo: (temperature: string) => `Raise to ${temperature}`,
  /** What a thermostat is set to now, beside the temperature to heat or cool it to. */
  setToNow: (name: string, temperature: string) =>
    `${name} is set to ${temperature} now`,
  on: "On",
  off: "Off",
  noRoom: "No room",
  everywhere: "Everywhere",
  floors: "Floors",
  rooms: "Rooms",
  zones: "Zones",
  useJson: 'Use JSON, such as { "on": true }',

  // The words a value reads as in a sentence, or on a trigger's card.
  wholeHome: "the whole home",
  /** After "in", which German draws together with it into "im". */
  wholeHomeAfterIn: "the whole home",
  /** At the start of a sentence, and as a choice. */
  wholeHomeFirst: "The whole home",
  placePreposition: {
    home: "in",
    room: "in",
    floor: "on",
    zone: "in",
  },
  daysSaid: {
    everyDay: "every day",
    weekdays: "on weekdays",
    weekends: "on weekends",
    each: {
      mon: "on Mondays",
      tue: "on Tuesdays",
      wed: "on Wednesdays",
      thu: "on Thursdays",
      fri: "on Fridays",
      sat: "on Saturdays",
      sun: "on Sundays",
    },
    /** Some days, by their short names: "on Mon, Thu". */
    some: (days: string) => `on ${days}`,
  },
  daysCard: {
    everyDay: "Every day",
    weekdays: "Weekdays",
    weekends: "Weekends",
    each: {
      mon: "Mondays",
      tue: "Tuesdays",
      wed: "Wednesdays",
      thu: "Thursdays",
      fri: "Fridays",
      sat: "Saturdays",
      sun: "Sundays",
    },
  },
  offset: {
    onTheDot: "on the dot",
    before: (minutes: number) =>
      plural("en", minutes, {
        one: "# minute before",
        other: "# minutes before",
      }),
    after: (minutes: number) =>
      plural("en", minutes, {
        one: "# minute after",
        other: "# minutes after",
      }),
  },
  offsetCard: {
    onTheDot: "On the dot",
    before: (minutes: number) => `${number("en", minutes)} min before`,
    after: (minutes: number) => `${number("en", minutes)} min after`,
  },
  forMinutes: (minutes: number) =>
    plural("en", minutes, { one: "# minute", other: "# minutes" }),
  forMinutesCard: (minutes: number) => `${number("en", minutes)} min`,
  /** How a state's field compares: "Office sensor's value is below 18". */
  operators: {
    equals: "is",
    not_equals: "is not",
    is_on: "is on",
    is_off: "is off",
    below: "is below",
    above: "is above",
  },
  valueOn: "on",
  valueOff: "off",
  anyPress: "Any press",
  /** What a value not chosen yet reads as. */
  choose: {
    room: "Choose a room",
    floor: "Choose a floor",
    zone: "Choose a zone",
    device: "Choose a device",
    one: "Choose one",
    time: "Choose a time",
    howLong: "Choose how long",
    lightLevel: "Choose a light level",
    level: "Choose a level",
    temperature: "Choose a temperature",
    any: "Choose",
  },
  /** What an optional value left out reads as. */
  any: {
    room: "any room",
    floor: "any floor",
    zone: "any zone",
    device: "any device",
    place: "anywhere",
    value: "any",
  },

  // Why it can't run, one line under the card it is about or on its page,
  // without a full stop.
  problem: {
    sharedId: "Two cards share an id",
    leadsToNothing: "A card leads to one that isn't there",
    appMissing: "The app this comes from isn't installed",
    cardGone: "This card is no longer there",
    appCardGone: (app: string) => `${app} no longer has this card`,
    unchecked: "Its settings couldn't be checked",
    namedMissing: {
      room: "The room it names isn't there",
      floor: "The floor it names isn't there",
      zone: "The zone it names isn't there",
      device: "The device it names isn't there",
      entity: "What it names isn't there",
    },
    namedRemoved: {
      room: "The room it names was removed",
      floor: "The floor it names was removed",
      zone: "The zone it names was removed",
      device: "The device it names was removed",
      entity: "What it names was removed",
    },
    lacksThis: "The device it names doesn't have this",
    cantDoThis: "The device it names can't do this",
    deviceCantDoThis: (device: string) => `${device} can't do this`,
    cantTakeThis: "The device it names can't take this",
    noButtons: "The device it names has no buttons",
    noSuchButton: "The device it names has no such button",
    noSuchPress: "The device it names doesn't have this press",
    deviceNoSuchPress: (device: string) => `${device} doesn't have this press`,
    noAppBrings: "No app brings what it names",
    needsWhen: "It needs a card under When",
    needsThen: "It needs a card under Then",
    noPath: "No card under When leads to one under Then",
    holdNeedsState: "Choose what changes before how long it holds",
    timesMustDiffer: "The two times must differ",
    chooseWhat: "Choose what it's about",
    notHeld: (app: string, permission: string) =>
      `${app} doesn't have ${quoted(permission)}`,
    mustNamePart: (app: string) => `${app} needs to name a device's part here`,
    mustNameDevice: (app: string) => `${app} needs to name a device here`,
    ownItemsOnly: (app: string) => `${app} can only use its own items here`,
    notRunning: (app: string) => `${app} isn't running`,
    paused: (app: string) => `${app} is paused`,
    // A value that doesn't fit what its field takes.
    needsValue: "This needs a value",
    tooSmall: "This value is too small",
    tooLarge: "This value is too large",
    moreThan: (limit: string) => `Use more than ${limit}`,
    orMore: (limit: string) => `Use ${limit} or more`,
    lessThan: (limit: string) => `Use less than ${limit}`,
    orLess: (limit: string) => `Use ${limit} or less`,
    characters: (count: number) =>
      plural("en", count, { one: "# character", other: "# characters" }),
    items: (count: number) =>
      plural("en", count, { one: "# item", other: "# items" }),
    fields: (count: number) =>
      plural("en", count, { one: "# field", other: "# fields" }),
    chooseOption: "Choose one of its options",
    format: "This value isn't written the way it takes",
    useNumber: "Use a number",
    useWholeNumber: "Use a whole number",
    useText: "Use text",
    chooseTrueOrFalse: "Choose true or false",
    wrongType: "This value is the wrong type",
    unknownField: "This field isn't accepted",
    doesntFit: "This value doesn't fit",
  },
};
