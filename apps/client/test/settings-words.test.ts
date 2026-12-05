import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import type { ClientInfo } from "@meetsanctum/auth-protocol";
import { describe, expect, it } from "vitest";

import { linkedDevicesWords, seenText } from "../src/linked-devices-words";
import { platformName } from "../src/platforms";
import { clientDetail } from "../src/settings-clients";
import { settingsTitles } from "../src/settings-title-words";
import { settingsWords } from "../src/settings-words";
import { appSettingsTitle, settingsPageTitle } from "../src/system-apps";

// Settings' first page, its general pages and Linked Devices in German.

describe("Settings' words in German", () => {
  it("translate every entry", () => {
    // Names, units and counts German writes as English does: "7 Apps".
    expect(
      untranslatedEntries(settingsWords.en, settingsWords.de, [
        "Apps",
        "System",
        "Name",
        "Celsius",
        "Fahrenheit",
        "7 Apps",
      ]),
    ).toEqual([]);
    expect(
      untranslatedEntries(settingsTitles.en, settingsTitles.de, [
        "Apps",
        "System",
      ]),
    ).toEqual([]);
    // Platforms' names, and the name field's.
    expect(
      untranslatedEntries(linkedDevicesWords.en, linkedDevicesWords.de, [
        "Name",
        "macOS",
        "Windows",
        "Linux",
        "iOS",
        "Android",
      ]),
    ).toEqual([]);
  });

  it("titles Settings' pages and an app's settings", () => {
    expect(settingsPageTitle("de", "main", {}, [])).toBe("Einstellungen");
    expect(settingsPageTitle("de", "rooms", {}, [])).toBe("Räume und Etagen");
    expect(settingsPageTitle("de", "clients", {}, [])).toBe(
      "Verknüpfte Geräte",
    );
    expect(settingsPageTitle("en", "clients", {}, [])).toBe("Linked Devices");
    expect(appSettingsTitle("de", "Weather")).toBe("Einstellungen für Weather");
    expect(appSettingsTitle("en", "Weather")).toBe("Weather Settings");
  });

  it("counts rooms, floors and other devices", () => {
    const { overview } = settingsWords.de;
    expect(overview.roomsOnFloors(3, 1)).toBe("3 Räume auf 1 Etage");
    expect(overview.thisDeviceAndOthers(1)).toBe("Dieses Gerät und 1 weiteres");
    expect(overview.thisDeviceAndOthers(2)).toBe("Dieses Gerät und 2 weitere");
    expect(settingsWords.de.attention.connected(1.2)).toBe(
      "Verbunden, Antwort nach 1,2 Sekunden",
    );
    expect(settingsWords.en.attention.connected(1)).toBe(
      "Connected, answered in 1 second",
    );
    expect(settingsWords.de.preferences.between(0.5, 1000)).toBe(
      "Verwende eine Zahl von 0,5 bis 1.000.",
    );
  });

  it("says when a linked device was seen, and its line, in the clock's language", () => {
    const clock = homeClock({ timeZone: "UTC" }).inLanguage("de");
    const now = new Date("2026-10-28T12:00:00Z");
    expect(seenText(clock, "2026-10-28T11:55:00Z", now)).toBe(
      "Vor 5 Minuten gesehen",
    );
    expect(seenText(clock, "2026-10-28T11:00:00Z", now)).toBe(
      "Vor einer Stunde gesehen",
    );
    expect(seenText(clock, null, now)).toBe("Nie gesehen");
    const tablet: ClientInfo = {
      id: "tablet",
      name: "Kitchen tablet",
      kind: "shared",
      platform: "web",
      transport: "pinned",
      address: null,
      personId: null,
      createdAt: "2026-10-26T12:00:00Z",
      lastSeenAt: null,
      connectedSince: null,
      current: false,
      reduceEffects: true,
      reduceMotion: false,
    };
    const rows: [Partial<ClientInfo>, string][] = [
      [{}, "Noch nicht verwendet"],
      [{ current: true, connectedSince: now.toISOString() }, "Dieses Gerät"],
      [{ connectedSince: now.toISOString() }, "Jetzt verbunden"],
      [{ lastSeenAt: "2026-10-28T00:01:00Z" }, "Heute verwendet"],
      [{ lastSeenAt: "2026-10-27T23:59:00Z" }, "Gestern verwendet"],
      [{ lastSeenAt: "2026-09-16T11:55:00Z" }, "Am 16. Sept. verwendet"],
    ];
    for (const [changes, used] of rows) {
      expect(
        clientDetail(clock, { ...tablet, ...changes }, undefined, now),
      ).toBe(`Gemeinsam · Webbrowser · ${used} · Effekte reduziert`);
    }
    expect(platformName("de", "web")).toBe("Webbrowser");
    expect(platformName("en", "web")).toBe("Web browser");
  });
});
