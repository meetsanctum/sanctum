import type { MenuItemConstructorOptions } from "electron";

import type { SidebarState } from "./shell.js";
import type { DesktopWords } from "./words.js";

// The menu bar on macOS, in place of Electron's, whose Help menu leads to
// Electron's site, in the desktop app's language (words.ts): every item has
// its label, those of roles too, which Electron would say in English. Items
// name the app by `app.name` ("About Sanctum", "Quit Sanctum"); the labels
// are in sentence case. The About panel shows the version and the commit
// the app was built from (src/main.ts). Only an unpackaged app reloads and
// has the developer tools. View starts with Show sidebar or Hide sidebar,
// ⌃⌘S as in Apple's apps, dimmed on the screens before the home, which have
// none, then Ask the Assistant, ⌘K, which opens the chat, dimmed while it
// can't open.
export function menuTemplate(options: {
  name: string;
  words: DesktopWords;
  isPackaged: boolean;
  sidebar?: SidebarState;
  toggleSidebar?: () => void;
  assistant?: boolean;
  askAssistant?: () => void;
}): MenuItemConstructorOptions[] {
  const { name, words } = options;
  const { app, edit, view, window } = words;
  const development: MenuItemConstructorOptions[] = options.isPackaged
    ? []
    : [
        { role: "reload", label: view.reload },
        { role: "forceReload", label: view.forceReload },
        { role: "toggleDevTools", label: view.developerTools },
        { type: "separator" },
      ];
  return [
    {
      role: "appMenu",
      submenu: [
        { role: "about", label: app.about(name) },
        { type: "separator" },
        { role: "services", label: app.services },
        { type: "separator" },
        { role: "hide", label: app.hide(name) },
        { role: "hideOthers", label: app.hideOthers },
        { role: "unhide", label: app.showAll },
        { type: "separator" },
        { role: "quit", label: app.quit(name) },
      ],
    },
    {
      role: "editMenu",
      label: edit.title,
      submenu: [
        { role: "undo", label: edit.undo },
        { role: "redo", label: edit.redo },
        { type: "separator" },
        { role: "cut", label: edit.cut },
        { role: "copy", label: edit.copy },
        { role: "paste", label: edit.paste },
        { role: "selectAll", label: edit.selectAll },
      ],
    },
    {
      label: view.title,
      submenu: [
        {
          label:
            options.sidebar === "shown" ? view.hideSidebar : view.showSidebar,
          accelerator: "Ctrl+Cmd+S",
          enabled: !!options.sidebar,
          click: () => options.toggleSidebar?.(),
        },
        {
          label: view.askAssistant,
          accelerator: "Cmd+K",
          enabled: options.assistant === true,
          click: () => options.askAssistant?.(),
        },
        { type: "separator" },
        ...development,
        { role: "resetZoom", label: view.actualSize },
        { role: "zoomIn", label: view.zoomIn },
        { role: "zoomOut", label: view.zoomOut },
        { type: "separator" },
        { role: "togglefullscreen", label: view.fullScreen },
      ],
    },
    {
      role: "windowMenu",
      label: window.title,
      submenu: [
        { role: "close", label: window.close },
        { role: "minimize", label: window.minimize },
        { role: "zoom", label: window.zoom },
        { type: "separator" },
        { role: "front", label: window.bringAllToFront },
      ],
    },
  ];
}
