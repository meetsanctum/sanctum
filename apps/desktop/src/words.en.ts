// What the desktop app shows in English: its menu bar, the items macOS
// names by their role included, and the box that says a link didn't open.
// Items that name the app take its name, `app.name`.

export const en = {
  app: {
    about: (name: string) => `About ${name}`,
    services: "Services",
    hide: (name: string) => `Hide ${name}`,
    hideOthers: "Hide others",
    showAll: "Show all",
    quit: (name: string) => `Quit ${name}`,
  },
  edit: {
    title: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    selectAll: "Select all",
  },
  view: {
    title: "View",
    showSidebar: "Show sidebar",
    hideSidebar: "Hide sidebar",
    askAssistant: "Ask the Assistant",
    reload: "Reload",
    forceReload: "Force reload",
    developerTools: "Developer tools",
    actualSize: "Actual size",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fullScreen: "Toggle full screen",
  },
  window: {
    title: "Window",
    close: "Close window",
    minimize: "Minimize",
    zoom: "Zoom",
    bringAllToFront: "Bring all to front",
  },
  linkDidntOpen: {
    title: "Couldn't open the link",
    detail: "Open docs.meetsanctum.com in your browser.",
  },
};
