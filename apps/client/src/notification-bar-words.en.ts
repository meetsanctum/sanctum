// What the notification bar says in English. A title is what a player
// says plays; a room's name is the household's, as typed.

export const en = {
  /** The bar, for a screen reader. */
  bar: "Notification bar",
  /** Something plays that names neither a title nor an app. */
  somethingPlaying: "Something is playing",
  /** Where it plays, from two rooms on: "2 rooms". */
  rooms: (count: number) => `${count} rooms`,
  /** What a screen reader hears of the item: "Midnight City, 2 rooms, Playing". */
  item: (title: string, where: string | null, state: string) =>
    [title, where, state].filter(Boolean).join(", "),
  playing: "Playing",
  paused: "Paused",
  /** Sanctum starts its apps, after a restart or an update. */
  startingApps: "Starting apps",
  /** The app under way, counted: "3 of 7". */
  appsCount: (count: number, total: number) => `${count} of ${total}`,
  /** Every app has finished starting, including those that failed or wait. */
  startupFinished: "Startup finished",
  /** Sanctum's update downloads or backs up. */
  updating: "Updating",
  updated: "Updated",
  /** The new version didn't start, or the update stopped before it did. */
  didntWork: "Update didn't work",
  /** The version before returns. */
  goingBack: "Going back",
};
