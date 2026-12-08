import { number, plural } from "@meetsanctum/app-sdk/words";

// What room and category pages say in English, and what of them Home and
// the sidebar show: the home's status, the categories' summaries, the
// lights' card, a room's Lights tile and a floor's lights, Security's
// overview of motion and a room's row of looks. A name in them is a room's,
// a floor's, a look's or a category's.

const percent = (value: number) =>
  number("en", value, { style: "unit", unit: "percent" });

export const en = {
  // The home's status and the sidebar's categories.
  noReadings: "No readings",
  /** How many players are playing: "2 playing". */
  playingCount: (count: number) => `${count} playing`,
  notPlaying: "Not playing",
  /** How many lights or switches haven't said whether they are on. */
  unknownCount: (count: number) => `${count} unknown`,
  /** How many don't answer: "2 offline". */
  offlineCount: (count: number) => `${count} offline`,
  /** A status tile, for a screen reader: "Environment, 21°". */
  statusLabel: (title: string, status: string) => `${title}, ${status}`,
  /**
   * The symbols at the end of a room page's top bar, for a screen reader:
   * "Living Room: Motion Now, Window open, Humidity 66%".
   */
  roomStatus: (room: string, said: string) => `${room}: ${said}`,

  // The summary cards a category's page opens with.
  /** Their group, for a screen reader: "Environment summary". */
  summary: (category: string) => `${category} summary`,
  /** How many sensors of a card's reading say nothing: "2 not known". */
  notKnown: (count: number) => `${count} not known`,

  // The home's lights, on their card and their buttons.
  allOff: "All off",
  turnOffLights: "Turn off lights",
  /** The card's switch while some are on: "Turn off 2 lights". */
  turnOffCount: (count: number) =>
    plural("en", count, {
      one: "Turn off # light",
      other: "Turn off # lights",
    }),
  // What the card's switch did, said to a screen reader.
  turnedOff: "Lights turned off",
  notTurnedOff: (count: number) =>
    plural("en", count, {
      one: "# light did not turn off",
      other: "# lights did not turn off",
    }),
  couldNotTurnOff: "The lights could not be turned off",

  // A room's Lights tile and its detail.
  /** What screen readers call the tile and its detail. */
  lightsIn: (room: string) => `Lights in ${room}`,
  /** What screen readers call a floor's lights' detail. */
  lightsOn: (floor: string) => `Lights on ${floor}`,
  // The switch at the foot of a room's page on a small screen.
  turnOnLights: "Turn on lights",
  /** What screen readers call it: "Turn on lights in Office". */
  turnOnLightsIn: (room: string) => `Turn on lights in ${room}`,
  turnOffLightsIn: (room: string) => `Turn off lights in ${room}`,
  /** The level of one light that is on: "60%". */
  level: (level: number) => percent(level),
  /** How many are on, all that answer: "3 on". */
  allOn: (on: number) => `${on} on`,
  /** How many are on, of those that answer: "2 of 3 on". */
  someOn: (on: number, of: number) => `${on} of ${of} on`,
  /** "3 on · 60%". */
  allOnAt: (on: number, level: number) => `${on} on · ${percent(level)}`,
  /** "2 of 3 on · 60%". */
  someOnAt: (on: number, of: number, level: number) =>
    `${on} of ${of} on · ${percent(level)}`,
  /** The detail's page for lights that only dim. */
  power: "Power",

  // Security's overview of motion in each room.
  motionLastDay: "Motion in the last 24 hours",
  /** A room's row, for a screen reader, with its day in a sentence. */
  motionRow: (room: string, status: string, day: string) =>
    `${room}, ${status}. ${day}`,

  // A room's row of looks: Natural Light and its moods.
  looksIn: (room: string) => `Looks in ${room}`,
  /** A look, for a screen reader: "Relax in Office". */
  lookIn: (look: string, room: string) => `${look} in ${room}`,
  /**
   * A look whose app isn't running, with the app's word as its tile shows
   * it: "Relax in Office: Paused".
   */
  lookInWhile: (look: string, room: string, state: string) =>
    `${look} in ${room}: ${state}`,
};
