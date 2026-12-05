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
  updating: {
    downloading: "Updating",
    backingUp: "Updating",
    goingBack: "Update didn't work",
    updated: "Updated",
    failed: "Update didn't work",
  },
  goingBack: "Going back",
  percent: (value: number) => `${value}%`,
};
