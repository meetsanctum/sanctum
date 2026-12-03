import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { attentionShort, attentionText, attentionTile } from "../src/attention";
import { attentionWords } from "../src/attention-words";
import { productName } from "../src/brand";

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
});
