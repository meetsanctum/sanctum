import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./home-words.en";

// What Home says in German.

export const de: Words<typeof en> = {
  edit: (home) => `${home} bearbeiten`,

  didntOpen: {
    settings: "Die Einstellungen wurden nicht geöffnet",
    automations: "Die Automationen wurden nicht geöffnet",
  },
  wentWrong:
    "Beim Anzeigen ist etwas schiefgegangen. Lade neu, um es erneut zu versuchen.",
  reload: "Neu laden",

  devices: "Geräte",
  nothingOn: (home) => `Auf ${home} ist noch nichts`,
  howToAdd: (home) =>
    `Lichter erscheinen hier, sobald sie verbunden sind. Um auch einen Sensor, eine Fernbedienung oder eine Steckdose hier zu zeigen, öffne das Gerät und wähle „Zu ${home} hinzufügen“.`,

  editHint: (home) =>
    `Wähle, was jeder Raum auf ${home} nach seinen Stimmungen zeigt, und in welcher Reihenfolge: Zieh eine Kachel oder verschieb sie mit den Pfeiltasten. Änderungen werden gesichert, während du sie machst.`,
  theDevice: "Das Gerät",
  moved: (device, position, count) => `${device}, ${position} von ${count}`,
  placeOnHome: (place, home) => `${place} auf ${home}`,
  placeNotOnHome: (place, home) => `${place}, nicht auf ${home}`,
  nothingInRoomOnHome: (room, home) => `Nichts aus ${room} ist auf ${home}.`,
  nothingHereOnHome: (home) => `Nichts von hier ist auf ${home}.`,
  notOnHome: (home) => `Nicht auf ${home}`,
  removeFrom: (device, home) => `${device} von ${home} entfernen`,
  addTo: (device, home) => `${device} zu ${home} hinzufügen`,
  move: (device) => `${device} verschieben`,
};
