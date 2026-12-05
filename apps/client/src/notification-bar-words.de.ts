import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./notification-bar-words.en";

// What the notification bar says in German.

export const de: Words<typeof en> = {
  bar: "Benachrichtigungsleiste",
  somethingPlaying: "Es läuft etwas",
  rooms: (count) => `${count} Räume`,
  item: (title, where, state) =>
    [title, where, state].filter(Boolean).join(", "),
  playing: "Läuft",
  paused: "Pausiert",
};
