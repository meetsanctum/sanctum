import type { MoodIcon } from "./moods/icons.js";
import type { SmartGroupId, SmartMoodId } from "./moods/smart.js";

// What Moods says in English: in its manifest, the names of its smart moods
// and on its pages. Times, light levels and
// names come written as the screen writes them; {id} in its piece's
// sentence is what Automations fills in.

export const en = {
  // Its manifest.
  name: "Moods",
  summary:
    "Moods for each room, and what remotes and motion do with its lights.",
  reasons: {
    places: "To keep moods for each room.",
    lights: "To set your lights when a mood runs.",
    presses: "So a press of a remote can run the mood you chose.",
    pressesAsked: "when you choose what a remote's press does",
    motion: "To turn a room's lights on when someone comes in.",
    motionAsked: "when you turn on lights for motion",
    lightLevel: "To leave a room's lights off while it is bright enough.",
    lightLevelAsked: "when you choose a light level for motion",
    workflows: "So presses and motion run what you chose for them.",
    workflowsAsked: "with presses and motion",
  },
  /** The page it adds to a remote's detail. */
  presses: "Presses",

  /** Its actions, as Automations and the activity log name them. */
  actions: {
    moods: "Moods",
    createMood: "Create a mood",
    updateMood: "Change a mood",
    deleteMood: "Delete a mood",
    orderMoods: "Order a room's moods",
    runMood: "Run a mood",
    previewMood: "Preview a mood",
    smartMoods: "Smart moods",
    assignSmartMood: "Add a smart mood",
    updateSmartMood: "Change a smart mood",
    presses: "What a remote's presses do",
    choosePress: "Choose what a press does",
    schedules: "Schedules",
    scheduleMood: "Schedule a mood",
    unscheduleMood: "Take a mood off the schedule",
    setTurnOn: "Choose how a room's lights turn on",
    slotMotion: "Run the scheduled mood on motion",
    applySchedule: "Run a room's schedule",
    motion: "What motion does to rooms' lights",
    setMotion: "Choose what motion does to a room's lights",
  },
  /** Its workflow step's words, with a sample mood for its preview. */
  runSentence: "Run {id}",
  /** The moods its room section's preview shows. */
  samples: { aurora: "Aurora", reading: "Reading", night: "Night" },

  /** The smart moods' catalog: each group's and mood's name, by its id. */
  smart: {
    groups: {
      color: "Colour",
      calm: "Relax",
      focus: "Focus",
      night: "Night",
      energy: "Energy",
    } satisfies Record<SmartGroupId, string>,
    moods: {
      "golden-hour": "Golden hour",
      candlelight: "Candlelight",
      lavender: "Lavender",
      "sea-glass": "Sea glass",
      hearth: "Hearth",
      "rose-garden": "Rose garden",
      daylight: "Daylight",
      "clear-sky": "Clear sky",
      reading: "Reading",
      studio: "Studio",
      "cool-mint": "Cool mint",
      "fresh-air": "Fresh air",
      linen: "Linen",
      glacier: "Glacier",
      citrus: "Citrus",
      "coral-reef": "Coral reef",
      spring: "Spring",
      solstice: "Solstice",
      "blue-hour": "Blue hour",
      lagoon: "Lagoon",
      "northern-sky": "Northern sky",
      orchid: "Orchid",
      jellyfish: "Jellyfish",
      papaya: "Papaya",
      rainforest: "Rainforest",
      midnight: "Midnight",
      moonlight: "Moonlight",
      embers: "Embers",
      twilight: "Twilight",
      "night-light": "Night light",
      "deep-ocean": "Deep ocean",
      velvet: "Velvet",
      stargazing: "Stargazing",
      aurora: "Aurora",
      "crimson-pulse": "Crimson pulse",
      chromaluminescentdreamscape: "Chroma",
      "quiet-harbor": "Quiet harbour",
      "circuit-bloom": "Circuit bloom",
      "late-night-library-warm-corners": "Library",
      morningsunshinethatneverquiteends: "Sunrise",
    } satisfies Record<SmartMoodId, string>,
  },

  // What every page says.
  cancel: "Cancel",
  save: "Save",
  done: "Done",
  keepIt: "Keep it",
  aMood: "A mood",
  aLight: "A light",
  lights: "Lights",
  /** A room's moods, as a list of them is labelled: "Office's moods". */
  moodsOf: (room: string) => `${room}'s moods`,
  /** A level, such as a light's brightness: 42%. */

  // Moods' main page, every room with lights.
  rooms: "Rooms",
  roomsHint: "Their moods, schedules and how their lights turn on",
  noRooms:
    "Rooms with lights show here. Rooms and their lights are set up in Settings.",
  /** What a room's schedule holds now, or which mood is next. */
  holdsUntil: (mood: string, end: string) => `${mood} until ${end}`,
  nextAt: (mood: string, start: string) => `${mood} at ${start}`,
  noSchedule: "No schedule",
  moodCount: (count: number) =>
    count === 0 ? "No moods yet" : count === 1 ? "1 mood" : `${count} moods`,
  turnsOnAsTheyWere: "Turns on as they were",
  onAndOffWithMotion: "On and off with motion",
  onWithMotion: "On with motion",
  offWithNoMotion: "Off with no motion",

  // A room's page: its moods to order and edit.
  roomMoods: (room: string) => `${room} moods`,
  moods: "Moods",
  edit: (mood: string) => `Edit ${mood}`,
  presets: "Presets",
  browsePresets: "Browse presets",
  searchPresets: (count: number) => `Search ${count} presets`,
  collection: "Collection",
  allCollections: "All collections",
  noPresets: "No matching presets",
  clearSearch: "Clear search",
  tryPreset: (name: string, room: string) =>
    `Try ${name} on the lights in ${room}.`,
  showingPreset: (name: string, room: string) =>
    `Showing ${name} on the lights in ${room}.`,
  thisMood: "this mood",
  copyLighting: "Copy room lighting",
  undo: "Undo",
  moodBrightness: "Mood brightness",
  allLightsOff: "All lights off",
  noDimmers: "No dimmable lights on",
  brightnessHelp:
    "Sets the brightest light and keeps the others in proportion. Lights that are off stay off.",
  includeNewLights: "Include new lights",
  automaticLights: (room: string) =>
    `Lights added to ${room} join the next time this mood runs.`,
  fixedLights: "Only lights already in this mood are included.",
  scheduleWithMotion:
    "Scheduled moods change lights that are already on. Moods with motion wait for movement while the lights are off.",
  newIn: (room: string) => `New mood in ${room}`,
  runIn: (mood: string, room: string) => `Run ${mood} in ${room}`,
  moreIn: (mood: string, room: string) => `Options for ${mood} in ${room}`,
  duplicate: "Duplicate",
  copyOf: (mood: string) => `${mood} copy`,
  chooseRoom: "Choose a room",
  firstMood: "Create your first mood",
  slotOnly: "Only during this time, when all the lights are off.",
  slotOff: "Only if motion turned them on and no one has changed them.",
  replaceMotion:
    "Saving this replaces the room-wide motion settings. Motion will only run during scheduled times you choose.",
  legacyMotion: "Room-wide motion",
  slotWait: (name: string, when: string) =>
    `Motion can start ${name} from ${when}.`,
  newMood: "New mood",
  dragToMove: "Drag a mood, or use the arrow keys, to change its place.",
  noLights: "Moods set the room's lights, and it has none yet.",

  // The mood editors.
  previewMood: "Preview mood",
  previewUnavailable: "No lights are available to preview this mood.",
  previewPartial: {
    title: "Some lights didn't show the mood",
    reason: "Check that the lights are online and try again.",
  },
  restoreFailed: {
    title: "Couldn't restore the previous light settings",
    reason: "Check the lights and adjust them if needed.",
  },
  previewFailed: {
    title: "The lights didn't show the mood",
    reason: "Moods couldn't send it to them. Try again in a moment.",
  },
  saveFailed: (mood: string | null) =>
    mood
      ? `Couldn't confirm that ${mood} was saved`
      : "Couldn't confirm that the mood was saved",
  deleteFailed: (mood: string) => `Couldn't confirm that ${mood} was deleted`,
  checkMoods:
    "Close Moods and reopen it to check the room's moods before trying again.",
  deleteAsk: (mood: string, scheduled: boolean) =>
    scheduled
      ? `Delete ${mood}? It comes off the schedule too.`
      : `Delete ${mood}?`,
  delete: "Delete",
  deleteMood: "Delete mood",
  moodName: "Name",
  namePlaceholder: "Mood name",
  icon: "Icon",
  /** Each icon a mood may have, for a screen reader. */
  icons: {
    sparkles: "sparkles",
    armchair: "armchair",
    baby: "baby",
    bath: "bath",
    bed: "bed",
    "book-open": "book open",
    briefcase: "briefcase",
    "cloud-moon": "cloud moon",
    coffee: "coffee",
    dumbbell: "dumbbell",
    film: "film",
    flame: "flame",
    flower: "flower",
    "gamepad-2": "gamepad",
    heart: "heart",
    house: "house",
    moon: "moon",
    music: "music",
    palette: "palette",
    "party-popper": "party popper",
    play: "play",
    star: "star",
    sun: "sun",
    sunrise: "sunrise",
    sunset: "sunset",
    trees: "trees",
    utensils: "utensils",
    waves: "waves",
    wine: "wine",
    zap: "zap",
  } satisfies Record<MoodIcon, string>,
  off: "Off",
  on: "On",
  offline: "Offline",
  colour: "Colour",

  // A room's schedule.
  schedule: "Schedule",
  everyDay: "Every day",
  now: "Now",
  nothingScheduled: "Nothing scheduled",
  dayNow: (summary: string, time: string) => `${summary}. Now ${time}.`,
  scheduleMood: "Schedule a mood",
  makeMoodFirst: "Make a mood first",
  isFree: (span: string) => `${span} is free`,
  dayIsFull: "The day is full",
  scheduleNote:
    "Each comes on at its start if one of the room's lights is on. Between them, the lights are left as they are.",
  /** "06:30 to 09:00", "22:00 to 06:30, overnight". */
  span: (start: string, end: string, overnight: boolean) =>
    overnight ? `${start} to ${end}, overnight` : `${start} to ${end}`,
  nextDay: (time: string) => `${time}, next day`,
  /** "1 hour", "45 minutes", "3 hours 30 minutes". */
  length: (hours: number, minutes: number) =>
    [
      hours > 0 && `${hours} ${hours === 1 ? "hour" : "hours"}`,
      minutes > 0 && `${minutes} minutes`,
    ]
      .filter(Boolean)
      .join(" "),
  /** When the lights last went dark: "at 08:15 today", "on 28 October". */
  today: (time: string) => `at ${time} today`,
  yesterday: (time: string) => `at ${time} yesterday`,
  onDay: (day: string) => `on ${day}`,

  // How a room's lights turn on.
  turningOn: "Turning the lights on",
  followSchedule: "Follow the schedule",
  followScheduleLine: "Or the lights that were on",
  asTheyWere: "Exactly as they were",
  asTheyWereLine: "Even during a scheduled mood",
  bringsMood: (mood: string, end: string) =>
    `Turning the lights on now brings ${mood}, until ${end}.`,
  bringsEachLight:
    "Turning the lights on now brings each light on as it remembers itself.",
  bringsBackAsTheyWere: (lights: string, when: string) =>
    `Turning the lights on now brings back ${lights} as they were ${when}.`,
  bringsBackThatWereOn: (lights: string, when: string) =>
    `Turning the lights on now brings back ${lights}, the lights that were on ${when}.`,

  // A scheduled mood's editor.
  scheduledMood: "Scheduled mood",
  when: "When",
  everyDayIn: (room: string) => `Every day, in ${room}`,
  from: "From",
  to: "To",
  /** A start another scheduled mood holds, when its mood is gone. */
  taken: "Taken",
  mood: "Mood",
  scheduledHereOnly: "Scheduled here only",
  notScheduled: "Not scheduled",
  comesOn: (start: string, mood: string) =>
    `At ${start} ${mood} comes on if one of the room's lights is on.`,
  untilBrings: (end: string, mood: string) =>
    `Until ${end}, turning the room's lights on brings ${mood}.`,
  takeOff: (mood: string | null) => `Take ${mood ?? "it"} off the schedule?`,
  remove: "Remove",
  removeFromSchedule: "Remove from the schedule",
  scheduleSaveFailed: "Couldn't confirm that the schedule was saved",
  scheduleRemoveFailed: "Couldn't confirm that this time was removed",
  checkSchedule:
    "Close Moods and reopen it to check the room's schedule before trying again.",
  checkScheduleNow: "Close Moods and reopen it to check the room's schedule.",

  // What motion does to a room's lights.
  motion: "Motion",
  turnOnWithMotion: "Turn the lights on with motion",
  onlyDarkerThan: "Only when it's darker than",
  anyLightLevel: "Any light level",
  turnOffWithNoMotion: "Turn the lights off with no motion",
  afterNoMotionFor: "After no motion for",
  asksMotion: "Moods asks to see motion when you turn this on",
  asksLightLevel: "Moods asks to see light levels when you choose one",
  seesSensorsOnceOn: "Moods sees your motion sensors once one of these is on.",
  /** How long with no motion: "10 minutes", "1 hour". */
  minutes: (minutes: number) =>
    minutes === 60 ? "1 hour" : `${minutes} minutes`,
  noMotionSensor: (room: string) => `${room} has no motion sensor`,
  whenEveryLightOff: (room: string) => `When every light in ${room} is off`,
  everyLightIn: (room: string) => `Every light in ${room}, however it came on`,
  readsNoLevel: (sensors: number) =>
    sensors > 1
      ? "Its motion sensors don't read the light level"
      : "Its motion sensor doesn't read the light level",
  readsNow: (room: string, level: string) => `${room} reads ${level} now`,
  noReading: (sensors: number) =>
    sensors > 1
      ? "No reading while they're offline"
      : "No reading while it's offline",
  waitingForReading: "Waiting for a reading",
  addSensor: (room: string) =>
    `To use these, add a motion sensor to ${room} in Settings.`,
  /** Some sensors offline, the others still seeing motion. */
  onlySomeSee: (
    offline: string,
    offlineCount: number,
    seeing: string,
    seeingCount: number,
  ) =>
    `${offline} ${offlineCount === 1 ? "is" : "are"} offline, so only ${seeing} ${seeingCount === 1 ? "sees" : "see"} motion until ${offlineCount === 1 ? "it's" : "they're"} back.`,
  /** Every sensor offline, and what motion can't do meanwhile. */
  noneSee: (offline: string, count: number, to: "on" | "off" | "onOrOff") =>
    `${offline} ${count === 1 ? "is" : "are"} offline, so motion can't turn the lights ${to === "onOrOff" ? "on or off" : to} until ${count === 1 ? "it's" : "they're"} back.`,
  severalSensors: (count: number) =>
    count === 2
      ? "With two sensors, there's motion if either sees it, and no motion once both have been quiet that long."
      : `With ${count} sensors, there's motion if any sees it, and no motion once all have been quiet that long.`,
  oneSensor: (room: string) =>
    `With motion, the lights come on as turning ${room} on brings. These run as two of the home's automations, changed only here.`,

  // The Presses page in a remote's detail.
  whatPressesDo: "What its presses do",
  pressesNeed: (seePresses: boolean) =>
    `To run a mood or switch lights with this remote, Moods needs to ${seePresses ? "see its presses" : "keep the automations its presses run"}.`,
  choosePresses: "Choose presses",
  /** The press Find a press heard: "That was the up button's hold". */
  heard: (press: string, button: string | null) => {
    const what = String(press).toLowerCase();
    if (!button) return `That was a ${what}`;
    return /^button \d/i.test(button)
      ? `That was ${button}'s ${what}`
      : `That was the ${String(button).toLowerCase()}'s ${what}`;
  },
  pressAButton: "Press a button on the remote",
  chooseItBelow: "Choose it below, or press another.",
  switchNothing: "While you're choosing, its presses switch nothing.",
  stop: "Stop",
  whenPressed: "When it's pressed",
  findAPress: "Find a press",
  notSure: "Not sure which is which? Press it on the remote.",
  justPressed: "Just pressed",
  chooseOnItsPage: "Choose what the press does with them on its page",
  pressesDidntLoad: {
    title: "Its presses didn't load",
    reason: "Close its detail and open it again.",
  },
  listeningDidntStop: {
    title: "Listening didn't stop",
    reason: "Press Stop again.",
  },
  findDidntFinish: {
    title: "Find a press didn't finish",
    reason: "Select Find a press to try again.",
  },
  pressNotConfirmed: {
    title: "Couldn't confirm the change to this press",
    reason:
      "Close the device detail and reopen it to check what this press does.",
  },
  // What a press does, as its row and its page say it.
  nothing: "Nothing",
  whichLights: "Which lights",
  someLights: "Some lights",
  allLights: "All lights",
  itsRoom: "Its room",
  itsFloor: "Its floor",
  noRoom: "No room",
  selectAll: "Select all",
  deselectAll: "Deselect all",
  chooseALight: "Choose at least one light.",
  cantDimLeftAlone:
    " Lights that can't dim are left alone when a press brightens or dims them.",
  /** A light in the picker, as it is now: "On · 80%", "Off · Can't dim". */
  cantDim: (now: string) => `${now} · Can't dim`,
  onAt: (level: string) => `On · ${level}`,
  /** What a press does to its lights, as its option reads. */
  verbs: {
    on: "On",
    toggle: "On or off",
    off: "Off",
    brighter: "Brighter",
    dimmer: "Dimmer",
    brightenWhileHeld: "Brighten while held",
    dimWhileHeld: "Dim while held",
    brightenOrDimWhileHeld: "Brighten or dim while held",
  },
  holdNote:
    "Brightening starts from off. Dimming stops at the lowest level and never switches a light off. Brighten or dim takes turns: each hold goes the other way.",
  pressNote:
    "Brighter starts from off. Dimmer stops at the lowest level and never switches a light off.",
  /** The lights a press is for, inside its line: "Office lights", "all lights". */
  everyLight: "all lights",
  placeLights: (place: string) => `${place} lights`,
  itsLights: "Its lights",
  countedLights: (count: number) => `${count} lights`,
  /** What a press does to its lights, in a line: "Office lights on". */
  doing: {
    on: (lights: string) => `${lights} on`,
    toggle: (lights: string) => `${lights} on or off`,
    off: (lights: string) => `${lights} off`,
    brighter: (lights: string) => `${lights} brighter`,
    dimmer: (lights: string) => `${lights} dimmer`,
    brightenWhileHeld: (lights: string) => `Brighten ${lights} while held`,
    dimWhileHeld: (lights: string) => `Dim ${lights} while held`,
    brightenOrDimWhileHeld: (lights: string) =>
      `Brighten or dim ${lights} while held`,
  },
  /** What the presses not chosen do, under the list. */
  defaultsNothing: "Presses you haven't chosen do nothing.",
  defaultsDimmer: (room: string | null) =>
    `Presses you haven't chosen work as a dimmer for ${room || "the room"}.`,
  defaultsSwitch: (room: string | null, holds: boolean) => {
    const lights = room ? `${room}'s lights` : "the room's lights";
    return holds
      ? `Presses you haven't chosen switch ${lights} on or off, and a hold brightens or dims them.`
      : `Presses you haven't chosen switch ${lights} on or off.`;
  },

  // The names of the automations Moods keeps for remotes and motion, in the
  // home's language; a press's own name comes from app-sdk's press words.
  workflowNames: {
    otherPresses: (remote: string) => `${remote}: presses not chosen`,
    lightsOnWithMotion: (room: string) => `${room} lights on with motion`,
    lightsOffWithNoMotion: (room: string) =>
      `${room} lights off with no motion`,
  },
};
