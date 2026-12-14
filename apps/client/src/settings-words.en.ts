import { plural } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";

// What Settings says in English on its first page and its general pages:
// the overview's rows, Needs Attention, Household, Apps and an app's
// Preferences.

const rooms = (count: number) =>
  plural("en", count, { one: "# room", other: "# rooms" });
const floors = (count: number) =>
  plural("en", count, { one: "# floor", other: "# floors" });

export const en = {
  /** How the home shows temperatures. */
  units: { celsius: "Celsius", fahrenheit: "Fahrenheit" },
  /** "3 apps", as the Apps row and Add Apps count them. */
  apps: (count: number) =>
    plural("en", count, { one: "# app", other: "# apps" }),
  /** "2 devices", as the Devices row and Needs Attention count them. */
  devices: (count: number) =>
    plural("en", count, { one: "# device", other: "# devices" }),
  // The overview's rows, each saying in a few words how its area stands.
  overview: {
    noRooms: "No rooms yet",
    rooms,
    floors,
    /** Every room is on a floor and every floor has one: "3 rooms on 2 floors". */
    roomsOnFloors: (roomCount: number, floorCount: number) =>
      `${rooms(roomCount)} on ${floors(floorCount)}`,
    noneYet: "None yet",
    nothingToDo: "Nothing to do",
    activity: "Who did what in the home",
    updatesWaiting: (count: number) =>
      plural("en", count, {
        one: "# update waiting",
        other: "# updates waiting",
      }),
    agents: (count: number) =>
      plural("en", count, { one: "# agent", other: "# agents" }),
    /** AI models are set up, but none is in use. */
    noneInUse: "None in use",
    thisDevice: "This device",
    thisDeviceAndOthers: (others: number) =>
      plural("en", others, {
        one: "This device and # other",
        other: "This device and # others",
      }),
  },
  attention: {
    title: "Needs Attention",
    checking: "Checking connection…",
    savingRoom: "Saving room…",
    turningOn: "Turning on…",
    /** What Check connection did: "Connected, answered in 1.2 seconds". */
    connected: (seconds: number) =>
      `Connected, answered in ${seconds === 1 ? "1 second" : `${seconds} seconds`}`,
    didntAnswer: (device: string) => `${device} didn't answer.`,
    isConnected: (device: string) => `${device} is connected.`,
    notChecked: (device: string) => `${device}'s connection wasn't checked`,
    movedTo: (room: string) => `Moved to ${room}`,
    movedElsewhere: "Moved to another room",
    inRoomNow: (device: string, room: string) => `${device} is in ${room} now.`,
    inAnotherRoomNow: (device: string) => `${device} is in another room now.`,
    notMoved: (device: string) => `${device} wasn't moved`,
    repaired: "Repaired",
    isRepaired: (device: string) => `${device} is repaired.`,
    isRemoved: (device: string) => `${device} is removed.`,
    turnedOn: "Turned on",
    isOnNow: (device: string) => `${device} is on.`,
    notTurnedOn: (device: string) => `${device} didn't turn on`,
    openSystem: "Open System",
    /** Open System on an app that stopped, for a screen reader. */
    openSystemToRestart: `Open System, to restart ${productName}`,
    openSettings: "Open settings",
    openSettingsOf: (app: string) => `Open ${app} settings`,
    remove: "Remove",
    removeDevice: (device: string) => `Remove ${device}`,
    repair: "Repair",
    repairDevice: (device: string) => `Repair ${device}`,
    checkConnection: "Check connection",
    checkAgain: "Check again",
    checkDevice: (device: string) => `Check ${device}'s connection`,
    chooseRoom: "Choose a room",
    turnOn: "Turn on",
    turnOnDevice: (device: string) => `Turn on ${device}`,
  },
  household: {
    name: "Name",
    latitude: "Latitude",
    longitude: "Longitude",
    elevation: "Elevation",
    dropsElevation:
      "The elevation goes with the latitude and longitude: without them, it is not saved.",
    timeZone: "Time zone",
    /** The time zone's placeholder: "For example, Europe/Zurich". */
    forExample: (zone: string) => `For example, ${zone}`,
    needsTimeZone:
      "Add the time zone too: Weather and natural light need it with the latitude and longitude.",
    where:
      "Weather and natural light work from where the home is. The elevation, in metres above sea level, is optional: it makes sunrise and sunset a few minutes more exact. Leave latitude and longitude empty to keep them to yourselves: the time zone still sets the home’s clock.",
    temperatureUnit: "Temperature unit",
    temperatureUnitHint:
      "How the home shows temperatures: in rooms, sensors and Weather.",
    currency: "Currency",
    currencyHint: "What the home counts money in, such as what energy costs.",
    hours: "24-hour time",
    hoursHint:
      "How the home writes times, as 14:30 or 2:30 PM: on every screen and device.",
    language: "Language",
    speaks: `Screens and smart speakers use it, and so do the names ${productName} gives devices. Smart speakers take a few minutes to learn a new language.`,
    /** The home's language, by its own name, has no voice. */
    speaksEnglish: (language: string) =>
      `Screens use it, and so do the names ${productName} gives devices. Smart speakers speak English, since ${language} isn’t available for speech.`,
    save: "Save",
    saved: "Saved.",
    notSaved: "The changes weren't saved",
    unknownPlace: `${productName} doesn't know that place. Check the numbers and the time zone.`,
    suggest: "Suggest from this network",
    suggestAbout:
      "The suggestion asks ipify.org and GeoJS where this network’s internet address is, and Open-Meteo how high that is. Nothing is saved until you save.",
    /** The suggestion found a place by its name. */
    foundNear: (place: string) => `Near ${place}. Check it, then save.`,
    found: "Found. Check it, then save.",
    notFound: "Couldn't find where the home is",
    notFoundReason:
      "The location services didn't answer. Enter the location yourself, or try again.",
  },
  addApps: {
    title: "Add Apps",
    /** An app the household removed, with the days its data is kept. */
    removed: (on: string, keptUntil: string) =>
      `Removed on ${on}. Its data is kept until ${keptUntil}.`,
    add: "Add",
    addApp: (app: string) => `Add ${app}`,
  },
  // An app's preferences on its settings page. A setting's title is the
  // app's.
  preferences: {
    title: "Preferences",
    notChanged: (setting: string) => `${setting} wasn't changed`,
    // What to change in a value the app refused, by the limits it declares.
    multipleBetween: (step: number, minimum: number, maximum: number) =>
      `Use a multiple of ${step} from ${minimum} to ${maximum}.`,
    multipleAtLeast: (step: number, minimum: number) =>
      `Use a multiple of ${step} that is at least ${minimum}.`,
    multipleAtMost: (step: number, maximum: number) =>
      `Use a multiple of ${step} that is at most ${maximum}.`,
    multiple: (step: number) => `Use a multiple of ${step}.`,
    between: (minimum: number, maximum: number) =>
      `Use a number from ${minimum} to ${maximum}.`,
    atLeast: (minimum: number) => `Use ${minimum} or more.`,
    atMost: (maximum: number) => `Use ${maximum} or less.`,
    /** A value the app refused without limits: text in quotes, a number or a switch as is. */
    cantUse: (app: string, value: string | number | boolean) =>
      `${app} can't use ${typeof value === "string" ? `“${value}”` : value}. Try a different one.`,
    cantUseThat: (app: string) => `${app} can't use that. Try a different one.`,
  },
};
