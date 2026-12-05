import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What the desktop app shows in German, in the words macOS gives the same
// items in its own apps.

export const de: Words<typeof en> = {
  app: {
    about: (name) => `Über ${name}`,
    services: "Dienste",
    hide: (name) => `${name} ausblenden`,
    hideOthers: "Andere ausblenden",
    showAll: "Alle einblenden",
    quit: (name) => `${name} beenden`,
  },
  edit: {
    title: "Bearbeiten",
    undo: "Widerrufen",
    redo: "Wiederholen",
    cut: "Ausschneiden",
    copy: "Kopieren",
    paste: "Einsetzen",
    selectAll: "Alles auswählen",
  },
  view: {
    title: "Darstellung",
    showSidebar: "Seitenleiste einblenden",
    hideSidebar: "Seitenleiste ausblenden",
    askAssistant: "Frag den Assistenten",
    reload: "Neu laden",
    forceReload: "Neu laden erzwingen",
    developerTools: "Entwicklerwerkzeuge",
    actualSize: "Originalgröße",
    zoomIn: "Vergrößern",
    zoomOut: "Verkleinern",
    fullScreen: "Vollbildmodus ein/aus",
  },
  window: {
    title: "Fenster",
    close: "Fenster schließen",
    minimize: "Im Dock ablegen",
    zoom: "Zoomen",
    bringAllToFront: "Alle nach vorne bringen",
  },
  linkDidntOpen: {
    title: "Der Link wurde nicht geöffnet",
    detail: "Öffne docs.meetsanctum.com in deinem Browser.",
  },
};
