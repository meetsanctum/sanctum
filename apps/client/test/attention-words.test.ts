import type { AppInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import {
  appAttentionText,
  attentionShort,
  attentionText,
  attentionTile,
} from "../src/attention";
import { attentionWords } from "../src/attention-words";
import { productName } from "../src/brand";
import { moods } from "./home-shell-fixtures";

// What needs attention says in German: every entry worded, and the lines
// and the dashboard's tile its helpers write.

const lamp = {
  id: "lamp",
  name: "Office Licht",
  availability: "offline",
  roomId: "office",
  leftAt: null,
  problem: null,
} as unknown as DeviceInfo;

describe("needs attention's words", () => {
  it("word every entry in German", () => {
    expect(
      untranslatedEntries(attentionWords.en, attentionWords.de, [
        "Offline",
        // A name and its problem, or Sanctum's problems, after a colon.
        "7: 8",
        `${productName}: 7`,
        "7 Apps",
      ]),
    ).toEqual([]);
  });

  it("write a device's line and the tile in German", () => {
    expect(attentionText("de", "room", lamp)).toBe(
      "Noch kein Raum: Wähle einen",
    );
    expect(attentionShort("de", "left", lamp)).toBe("Nicht gekoppelt");
    expect(
      attentionTile("de", [
        { device: lamp, reasons: ["offline"] },
        { device: { ...lamp, id: "desk" }, reasons: ["room"] },
      ]),
    ).toMatchObject({
      title: "Aufmerksamkeit",
      value: "2 Geräte",
      label:
        "Aufmerksamkeit, 2 Geräte: Office Licht ist offline, Office Licht hat keinen Raum",
    });
  });

  it("shows a paused app and the permission it needs in German", () => {
    const paused: AppInfo = {
      ...moods,
      state: "paused",
      permissions: [],
      requests: [
        {
          id: "devices.control:light",
          reason: "To set them.",
          needed: true,
          asked: null,
          startsOn: false,
        },
      ],
    };
    const clock = homeClock({ language: "de" });
    expect(appAttentionText("de", clock, paused)).toBe(
      "Pausiert: Die App braucht die Berechtigung „Deine Lichter steuern“",
    );
    expect(appAttentionText("de", clock, { ...paused, requests: [] })).toBe(
      "Pausiert: Eine erforderliche Berechtigung ist ausgeschaltet",
    );
    expect(attentionTile("de", [], [], "celsius", [paused])).toMatchObject({
      value: "Pausiert",
      label: "Moods ist pausiert",
    });
  });
});
