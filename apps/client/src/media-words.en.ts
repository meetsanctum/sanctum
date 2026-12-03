import { number } from "@meetsanctum/app-sdk/words";

import { durationText } from "./device-history-data";

// What media players say in English: on a player's tile, in Media's
// summary, on its Playing, Remote and Volume pages, and on its History. A
// name in them is the player's, as the household has it; a title or an
// app's name is the player's own. Days and times in them are the home
// clock's, in the same language.

const duration = (seconds: number) => durationText("en", seconds);

export const en = {
  notResponding: "Not responding",
  notPlaying: "Not playing",
  off: "Off",
  on: "On",
  playing: "Playing",
  paused: "Paused",
  loading: "Loading",
  /** What a tile says while something plays: "Playing · Slow Horses". */
  playingWhat: (what: string) => `Playing · ${what}`,
  pausedWhat: (what: string) => `Paused · ${what}`,
  loadingWhat: (what: string) => `Loading · ${what}`,
  /** An app open with nothing playing: "On · Netflix". */
  onWith: (app: string) => `On · ${app}`,
  // Media's summary, a card for each type the home's players are shown as.
  types: {
    tv: "TVs",
    speaker: "Speakers",
    "smart-speaker": "Smart Speakers",
    "media-player": "Media Players",
  },
  /** "2 playing". */
  countPlaying: (count: number) => `${count} playing`,

  // Playing.
  /** A show's place, under its title: "Season 2, Episode 5". */
  seasonEpisode: (season: number, episode: number) =>
    `Season ${season}, Episode ${episode}`,
  /** Its timeline's slider, for a screen reader: "Where Living Room TV is". */
  whereIs: (name: string) => `Where ${name} is`,
  /** "1:05 of 42:10". */
  positionOf: (at: string, length: string) => `${at} of ${length}`,
  /** What plays is a live stream, such as a radio station, under its bar. */
  live: "Live",
  previous: "Previous",
  next: "Next",
  play: (name: string) => `Play ${name}`,
  pause: (name: string) => `Pause ${name}`,
  /** With a button dimmed because the app playing doesn't take it now. */
  notTakenNow: (app: string) => `${app} doesn't take this now.`,
  // What a screen reader hears of a press on Playing that didn't work.
  didntSkipBack: (name: string) => `${name} didn't skip back.`,
  didntSkipForward: (name: string) => `${name} didn't skip forward.`,
  didntPlay: (name: string) => `${name} didn't play.`,
  didntPause: (name: string) => `${name} didn't pause.`,

  // Remote and Volume.
  turnOn: (name: string) => `Turn on ${name}`,
  turnOff: (name: string) => `Turn off ${name}`,
  /** "Living Room TV volume". */
  volumeOf: (name: string) => `${name} volume`,
  volumeUp: "Turn the volume up",
  volumeDown: "Turn the volume down",
  /** A volume's level: "40%". */
  level: (level: number) =>
    number("en", level, { style: "unit", unit: "percent" }),
  mute: (name: string) => `Mute ${name}`,
  // What a screen reader hears of a press on Remote or Volume that didn't
  // work.
  didntTurnOn: (name: string) => `${name} didn't turn on.`,
  didntTurnOff: (name: string) => `${name} didn't turn off.`,
  wasntMuted: (name: string) => `${name} wasn't muted.`,
  wasntUnmuted: (name: string) => `${name} wasn't unmuted.`,
  volumeNotUp: (name: string) => `${name}'s volume wasn't turned up.`,
  volumeNotDown: (name: string) => `${name}'s volume wasn't turned down.`,
  volumeNotChanged: (name: string) => `${name}'s volume wasn't changed.`,
  muteMicrophones: (name: string) => `Mute ${name}'s microphones`,
  // What a screen reader hears of a microphones' mute that didn't work.
  microphonesNotMuted: (name: string) => `${name}'s microphones weren't muted.`,
  microphonesNotUnmuted: (name: string) =>
    `${name}'s microphones weren't unmuted.`,

  // History.
  band: "Playing over the last 24 hours",
  eachDay: "How long it played each day",
  nothingPlayed: "Nothing played",
  /** A day's time in a screen reader's list: "played for 40 min". */
  playedFor: (duration: string) => `played for ${duration}`,
  /** What the last 24 hours come to: "Played 2 h 25 min". */
  played: (seconds: number) => `Played ${duration(seconds)}`,
  /** "Nothing played since 13:56". */
  nothingPlayedSince: (time: string) => `Nothing played since ${time}`,
  offlineSince: (time: string) => `Offline since ${time}`,
  offlineWholeTime: "Offline the whole time",
  /** A player with power, how long it was on: "On for 3 h". */
  onFor: (seconds: number) => `On for ${duration(seconds)}`,
  offSince: (time: string) => `Off since ${time}`,
  offWholeTime: "Off the whole time",
  playingSince: (time: string) => `Playing since ${time}`,
  playingWholeTime: "Playing the whole time",
  /** When it last played today: "Last played 09:05–10:40". */
  lastPlayed: (times: string) => `Last played ${times}`,
  /** "Last played on Mon". */
  lastPlayedOn: (day: string) => `Last played on ${day}`,
  /** About how long a day, near enough to read at a glance: "Played about 40 min a day". */
  playedADay: (seconds: number) => `Played about ${duration(seconds)} a day`,
  /** Until a day has ended: "Played 14 min today". */
  playedToday: (seconds: number) => `Played ${duration(seconds)} today`,
  nothingPlayedWeek: {
    allWeek: "Nothing played all week",
    today: "Nothing played today",
    /** "Nothing played since Mon". */
    since: (day: string) => `Nothing played since ${day}`,
  },
};
