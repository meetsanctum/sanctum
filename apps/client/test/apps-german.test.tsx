// @vitest-environment jsdom
import type { AppInfo, AvailableApp } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddAppSheet, shortfallWords } from "../src/add-app-sheet";
import { deletingWords } from "../src/app-delete-data";
import { removalWords } from "../src/app-remove";
import { processorWords, restartsWords } from "../src/app-running";
import { appsWords } from "../src/apps-words";

// Adding and managing apps in German: every entry worded, the helpers that
// word an app's sheets, and the add sheet marked as German.

const request = (id: string, needed: boolean) => ({
  id,
  reason: "Damit Stimmungen laufen.",
  needed,
  asked: null,
  startsOn: !needed,
});
const moods = {
  id: "sanctum.example",
  name: "Moods",
  version: "1.0.0",
  summary: null,
  icon: null,
  requests: [
    request("places.read", true),
    request("devices.read:motion", false),
  ],
  memory: 128,
  data: 256,
  adds: { devices: true },
  shortfalls: [],
} satisfies AvailableApp;

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("the words of adding and managing apps", () => {
  it("word every entry in German", () => {
    expect(
      untranslatedEntries(appsWords.en, appsWords.de, [
        "Widget",
        "Widgets",
        "Sensor",
        "Thermostat",
      ]),
    ).toEqual([]);
  });

  it("say what removing and deleting an app takes", () => {
    const app = { name: "Moods" } as AppInfo;
    expect(
      removalWords("de", app, {
        devices: 3,
        workflows: [{ id: "w1", name: "Morgen" }],
        widgets: 0,
        roomSections: 0,
      }),
    ).toEqual({
      lines: ["Ihre 3 Geräte verlassen dein Zuhause."],
      automations: {
        title: "1 Automation verwendet sie:",
        line: "Morgen. Sie wird ausgeschaltet und meldet, dass Moods fehlt.",
      },
      back: "Fügst du sie innerhalb von 30 Tagen wieder hinzu, kommen ihre Geräte mit ihren Räumen und ihrem Verlauf sowie ihre Einstellungen zurück, wie sie waren.",
    });
    expect(deletingWords("de", moods)).toMatch(/^Ihre Geräte, deren Verlauf/);
  });

  it("word a shortfall, a restart and the processor's share", () => {
    expect(
      shortfallWords(
        "de",
        { kind: "space", needs: 3e9, free: 1e9 },
        "Moods",
        [],
      ),
    ).toMatchObject({
      title: "Nicht genug Speicher für Moods",
      line: "Um Moods hinzuzufügen, gib 2 GB frei. Sanctum hält etwas Speicher für Updates und deine anderen Apps frei.",
      fix: { label: "Speicher freigeben" },
    });
    expect(
      restartsWords(
        homeClock({
          timeZone: "UTC",
          language: "de",
          now: () => new Date("2026-12-01T17:00:00Z"),
        }),
        "Moods",
        {
          recent: 2,
          last: { at: "2026-12-01T16:53:25Z", failure: "failed_start" },
        },
      ),
    ).toEqual({
      figure: "2 in 10 Minuten",
      line: "Zuletzt um 16:53: Sie ist nicht gestartet",
    });
    expect(processorWords("de", 49.6)).toMatch(/^50\s%$/);
  });
});

describe("the add sheet in German", () => {
  it("asks in German and marks itself so", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.createElement("div"));
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <AddAppSheet
            app={moods}
            apps={[]}
            onAdded={() => {}}
            onClose={() => {}}
          />
        </LanguageProvider>,
      ),
    );
    const sheet = document.querySelector('[role="dialog"]')!;

    expect(sheet.getAttribute("lang")).toBe("de");
    expect(sheet.textContent).toContain("Moods hinzufügen?");
    expect(sheet.textContent).toContain("Sie braucht Folgendes");
    expect(sheet.textContent).toContain("Arbeitsspeicher");
    expect(sheet.textContent).toContain("Bis zu 128 MB");
    await act(async () => root.unmount());
  });
});
