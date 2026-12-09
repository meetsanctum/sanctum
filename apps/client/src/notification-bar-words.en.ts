// What the notification bar says in English. A title is what a player
// says plays; a room's name is the household's, as typed.

export const en = {
  /** The bar, for a screen reader. */
  bar: "Notification bar",
  /** Something plays that names neither a title nor an app. */
  somethingPlaying: "Something is playing",
  /** Where it plays, from two rooms on: "2 rooms". */
  rooms: (count: number) => `${count} rooms`,
  /** How many speakers play it, from two on: "2 speakers". */
  speakers: (count: number) => `${count} speakers`,
  /** How many players play it, a TV among them: "3 players". */
  players: (count: number) => `${count} players`,
  /** What a screen reader hears of the item: "Midnight City, 2 rooms, Playing". */
  item: (title: string, where: string | null, state: string) =>
    [title, where, state].filter(Boolean).join(", "),
  /**
   * What a screen reader hears of the bar with several items, which opens
   * them as a list: "2 things under way: Updating, 42%; Midnight City,
   * Kitchen, Playing. Show them".
   */
  several: (labels: readonly string[]) =>
    `${labels.length} things under way: ${labels.join("; ")}. Show them`,
  /**
   * What a screen reader hears of the bar with one item that several
   * players play, which opens them as a list: "Midnight City, Office, 2
   * speakers, Playing. Show them".
   */
  showPlayers: (label: string) => `${label}. Show them`,
  /** The list of everything on the bar, for a screen reader. */
  list: "Under way",
  playing: "Playing",
  paused: "Paused",
  /** Sanctum starts its apps, after a restart or an update. */
  startingApps: "Starting apps",
  /** The app under way, counted: "3 of 7". */
  appsCount: (count: number, total: number) => `${count} of ${total}`,
  /** Every app has started. */
  allRunning: "Everything is running",
  /** Sanctum's update downloads or backs up. */
  updating: "Updating",
  updated: "Updated",
  /** The new version didn't start, or the update stopped before it did. */
  didntWork: "Update didn't work",
  /** The version before returns. */
  goingBack: "Going back",
  /** A washing machine, a dryer or a dishwasher started under a minute ago. */
  machineStarted: "Running",
  /** How long one has run: "42 min", "1 h 12 min". */
  machineRanFor: (minutes: number) =>
    minutes < 60
      ? `${minutes} min`
      : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`,
  /** One that has finished its programme. */
  machineFinished: "Finished",
  /**
   * What a screen reader hears of it: "Bathroom Washing Machine, running,
   * 42 min", "Bathroom Washing Machine, finished".
   */
  machine: (name: string, running: boolean, value: string | null) =>
    [name, running ? "running" : "finished", value].filter(Boolean).join(", "),
};
