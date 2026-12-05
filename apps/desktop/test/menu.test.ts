import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import type { MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";

import { menuTemplate } from "../src/menu.js";
import { desktopLanguage, desktopWords } from "../src/words.js";

const english = { name: "Sanctum", words: desktopWords.en };

function items(template: MenuItemConstructorOptions[]) {
  return template.flatMap((menu) =>
    Array.isArray(menu.submenu) ? menu.submenu : [],
  );
}

describe("menuTemplate", () => {
  it.each([true, false])(
    "keeps window closing and page zoom available (packaged: %s)",
    (isPackaged) => {
      const menus = menuTemplate({ ...english, isPackaged });
      const windowMenu = menus.find((menu) => menu.role === "windowMenu")!;
      const viewMenu = menus.find((menu) => menu.label === "View")!;
      expect(items([windowMenu]).map((item) => item.role)).toContain("close");
      expect(items([viewMenu]).map((item) => item.role)).toEqual(
        expect.arrayContaining(["resetZoom", "zoomIn", "zoomOut"]),
      );
    },
  );

  it("leaves reloading and the developer tools out of a packaged app", () => {
    const roles = items(menuTemplate({ ...english, isPackaged: true })).map(
      (item) => item.role,
    );
    expect(roles).not.toContain("reload");
    expect(roles).not.toContain("forceReload");
    expect(roles).not.toContain("toggleDevTools");
    expect(roles).toContain("togglefullscreen");
  });

  it("keeps them in an unpackaged app", () => {
    const roles = items(menuTemplate({ ...english, isPackaged: false })).map(
      (item) => item.role,
    );
    expect(roles).toEqual(
      expect.arrayContaining(["reload", "forceReload", "toggleDevTools"]),
    );
  });

  it("starts View with the sidebar's item, ⌃⌘S, named for what it does", () => {
    const toggleSidebar = vi.fn();
    const first = (sidebar?: "shown" | "hidden" | null) =>
      items([
        menuTemplate({
          ...english,
          isPackaged: true,
          sidebar,
          toggleSidebar,
        }).find((menu) => menu.label === "View")!,
      ])[0]!;
    expect(first("shown")).toMatchObject({
      label: "Hide sidebar",
      accelerator: "Ctrl+Cmd+S",
      enabled: true,
    });
    expect(first("hidden")).toMatchObject({
      label: "Show sidebar",
      enabled: true,
    });
    // The screens before the home have none: dimmed, not hidden.
    expect(first(null)).toMatchObject({
      label: "Show sidebar",
      enabled: false,
    });
    expect(first(undefined).enabled).toBe(false);
    (first("shown").click as () => void)();
    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });

  it("follows it with Ask the Assistant, ⌘K, dimmed while the chat can't open", () => {
    const askAssistant = vi.fn();
    const second = (assistant?: boolean) =>
      items([
        menuTemplate({
          ...english,
          isPackaged: true,
          assistant,
          askAssistant,
        }).find((menu) => menu.label === "View")!,
      ])[1]!;
    expect(second(true)).toMatchObject({
      label: "Ask the Assistant",
      accelerator: "Cmd+K",
      enabled: true,
    });
    expect(second(false).enabled).toBe(false);
    expect(second(undefined).enabled).toBe(false);
    (second(true).click as () => void)();
    expect(askAssistant).toHaveBeenCalledTimes(1);
  });

  it("has no Help menu leading to Electron's site", () => {
    const menus = menuTemplate({ ...english, isPackaged: true });
    expect(menus.map((menu) => menu.role ?? menu.label)).toEqual([
      "appMenu",
      "editMenu",
      "View",
      "windowMenu",
    ]);
  });

  it("sets its labels in sentence case, names apart", () => {
    // Its own name, and the Assistant's, an app's name.
    for (const item of items(menuTemplate({ ...english, isPackaged: false }))) {
      if (item.label) {
        const label = item.label
          .replace(english.name, "")
          .replace("Assistant", "assistant")
          .trim();
        expect(label.slice(1)).toBe(label.slice(1).toLowerCase());
      }
    }
  });

  it("labels every item, so none is left in Electron's English", () => {
    const menus = menuTemplate({ ...english, isPackaged: false });
    const unlabelled = [...menus, ...items(menus)].filter(
      (item) =>
        item.type !== "separator" && item.role !== "appMenu" && !item.label,
    );
    expect(unlabelled).toEqual([]);
  });

  it("says Electron's own labels where English had them", () => {
    const labels = items(menuTemplate({ ...english, isPackaged: true })).map(
      (item) => item.label,
    );
    expect(labels).toEqual(
      expect.arrayContaining([
        "About Sanctum",
        "Hide Sanctum",
        "Quit Sanctum",
        "Undo",
        "Minimize",
      ]),
    );
  });
});

describe("the menu in German", () => {
  const german = menuTemplate({
    name: "Sanctum",
    words: desktopWords.de,
    isPackaged: false,
    sidebar: "shown",
  });

  it("names the menus and their items as macOS does in German", () => {
    expect(german.map((menu) => menu.label)).toEqual([
      undefined,
      "Bearbeiten",
      "Darstellung",
      "Fenster",
    ]);
    const labelsByRole = Object.fromEntries(
      items(german)
        .filter((item) => item.role)
        .map(({ role, label }) => [role, label]),
    );
    expect(labelsByRole).toEqual({
      about: "Über Sanctum",
      services: "Dienste",
      hide: "Sanctum ausblenden",
      hideOthers: "Andere ausblenden",
      unhide: "Alle einblenden",
      quit: "Sanctum beenden",
      undo: "Widerrufen",
      redo: "Wiederholen",
      cut: "Ausschneiden",
      copy: "Kopieren",
      paste: "Einsetzen",
      selectAll: "Alles auswählen",
      reload: "Neu laden",
      forceReload: "Neu laden erzwingen",
      toggleDevTools: "Entwicklerwerkzeuge",
      resetZoom: "Originalgröße",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
      togglefullscreen: "Vollbildmodus ein/aus",
      close: "Fenster schließen",
      minimize: "Im Dock ablegen",
      zoom: "Zoomen",
      front: "Alle nach vorne bringen",
    });
    expect(
      items(german).find((item) => item.accelerator === "Ctrl+Cmd+S"),
    ).toHaveProperty("label", "Seitenleiste ausblenden");
  });

  it("words every entry in German", () => {
    expect(untranslatedEntries(desktopWords.en, desktopWords.de)).toEqual([]);
  });
});

describe("the desktop app's language", () => {
  const pick = desktopLanguage;

  it("takes the first of the system's languages it has, by language alone", () => {
    expect(pick(["de-CH", "en-GB"])).toBe("de");
    expect(pick(["fr-FR", "de-DE", "en-US"])).toBe("de");
    expect(pick(["en-GB", "de-DE"])).toBe("en");
  });

  it("falls back to English", () => {
    expect(pick(["fr-FR", "it-IT"])).toBe("en");
    expect(pick([])).toBe("en");
  });
});
