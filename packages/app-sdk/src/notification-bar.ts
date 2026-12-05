// The notification bar lists what's under way in the home. GET
// /api/notification-bar returns { items } in order, front first. The core
// sends the full list in a notificationBar message over /api/live when it
// changes. POST /api/notification-bar/seen { id } says someone has seen an
// item that waits for that, such as a failed update.

/** A player on the notification bar: its device and its media capability. */
export type NotificationBarPlayer = { device: string; capability: string };

/**
 * Something playing: one player, or players sharing one stream, as their
 * driver says by a group key. It stays while one of them plays, and for 10
 * minutes after they all paused.
 */
export type NotificationBarPlaying = {
  kind: "playing";
  id: string;
  /** The IDs of the rooms its players are in, with duplicates removed. */
  rooms: string[];
  /** Its players, the one that started first in front. */
  players: NotificationBarPlayer[];
  /** Whether one of them plays or loads; false while all are paused. */
  playing: boolean;
};

/**
 * The core's app startup progress. It stays until each app has started,
 * failed or is waiting for something outside startup, then for 4 seconds
 * with `started` equal to `total`.
 */
export type NotificationBarStarting = {
  kind: "starting";
  id: "starting";
  /** How many of them are done starting. */
  started: number;
  /** How many apps start: all but those paused, stopped or off. */
  total: number;
};

/**
 * Sanctum's update, while it downloads and backs up, as it goes back after
 * the new version didn't start, once it is done, and once it didn't work.
 * The core is away while it restarts, so nothing shows then.
 *
 * - `downloading`: `share` says how much of it is on the host, 0 to 1.
 * - `backingUp`: the core is about to stop to back up the home's data.
 * - `goingBack`: the new version didn't start, and the one before returns.
 * - `updated`: for 4 seconds, once every app has started.
 * - `failed`: until someone opens Updates (`POST /api/notification-bar/seen`).
 */
export type NotificationBarUpdating = {
  kind: "updating";
  id: "update";
  step: "downloading" | "backingUp" | "goingBack" | "updated" | "failed";
  /** While downloading, how much of it is on the host, from 0 to 1. */
  share?: number;
};

export type NotificationBarItem =
  NotificationBarStarting | NotificationBarUpdating | NotificationBarPlaying;
