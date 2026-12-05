// The notification bar: what is under way in the home right now, as the
// core keeps it for every screen. The shell draws it on the bottom edge and
// shows each item on the pages it belongs to; pressing one opens a page.
// The core sends the whole list, in its order, front first, over /api/live
// as it changes, and GET /api/notification-bar reads it.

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
  /**
   * Where it is heard, the rooms of its players: it shows on Home and on
   * those rooms' pages, and on Home alone when none has a room.
   */
  rooms: string[];
  /** Its players, the one that started first in front. */
  players: NotificationBarPlayer[];
  /** Whether one of them plays or loads; false while all are paused. */
  playing: boolean;
};

/**
 * Sanctum starting its apps, after a restart or a power cut: on every page
 * until each has started, failed or stopped to wait for something, then for
 * 4 seconds with `started` equal to `total`.
 */
export type NotificationBarStarting = {
  kind: "starting";
  id: "starting";
  /** How many of them are done starting. */
  started: number;
  /** How many apps start: all but those paused, stopped or off. */
  total: number;
};

export type NotificationBarItem =
  NotificationBarStarting | NotificationBarPlaying;
