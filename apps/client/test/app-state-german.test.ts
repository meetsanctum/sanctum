import type { AppInfo, AppRun, AppState } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { turningOffWords, waitingTitle } from "../src/app-state";
import { appStateWords } from "../src/app-state-words";
import { appBriefWord, appStatus } from "../src/app-status";
import { waitingAttentionText } from "../src/app-update-waiting";
import { appAttentionText } from "../src/attention";
import { productName } from "../src/brand";

// An app's state in German: every entry worded, and the status, notice and
// attention lines its helpers write.

const app = (state: AppState, run?: AppRun): AppInfo =>
  ({
    id: "sanctum.example",
    name: "Example",
    version: "0.10.0",
    icon: null,
    pages: [],
    permissions: [],
    requests: [{ id: "devices.control:light", needed: true }],
    state,
    ...(run ? { run } : {}),
    settings: null,
    provides: {
      entities: [],
      widgets: [{ id: "card" }],
      roomSections: [{ title: "Stimmungen", kind: "tiles" }],
      devicePages: [],
    },
  }) as unknown as AppInfo;

const since = "2026-12-01T16:53:25.000Z";

describe("an app's state in German", () => {
  it("words every entry", () => {
    expect(
      untranslatedEntries(appStateWords.en, appStateWords.de, [
        "Apps",
        "Version 7",
      ]),
    ).toEqual([]);
  });

  it("says its status, with why and what stopped it", () => {
    expect(appBriefWord("de", "restarting")).toBe("Wird neu gestartet");
    expect(
      appStatus(
        "de",
        app("failed", { since, failures: 5, lastFailure: "out_of_memory" }),
      ),
    ).toEqual({
      tone: "wrong",
      word: "Läuft nicht",
      brief: "notRunning",
      reason:
        "Nach 5 Fehlern in 10 Minuten gestoppt. Zuletzt: Ihr ist der Arbeitsspeicher ausgegangen.",
    });
    expect(appStatus("de", app("paused")).reason).toBe(
      "Braucht „Deine Lichter steuern“",
    );
    expect(waitingTitle("de", app("waiting", { since }))).toBe(
      `Example wartet auf ${productName}`,
    );
  });

  it("keeps a reason the app gives as it gives it", () => {
    const custom = app("waiting", {
      since,
      waitingFor: "Radio unavailable",
      ownWait: true,
    });
    expect(waitingTitle("de", custom)).toBe(
      "Example wartet: Radio unavailable",
    );
    const own = app("waiting", {
      since,
      waitingFor: "Wartet auf Zigbee2MQTT",
      ownWait: true,
    });
    expect(waitingTitle("de", own)).toBe("Example wartet auf Zigbee2MQTT");
  });

  it("words what the core says it waits for", () => {
    const waits = (waitingCode: NonNullable<AppRun["waitingCode"]>) =>
      app("waiting", {
        since,
        waitingFor: appStateWords.en.waits[waitingCode],
        waitingCode,
      });
    expect(appStatus("de", waits("dataBack")).reason).toBe(
      "Wartet darauf, dass ihre Daten zurückkommen",
    );
    expect(waitingTitle("de", waits("dataBack"))).toBe(
      "Example wartet darauf, dass ihre Daten zurückkommen",
    );
    expect(waitingTitle("de", waits("reachDevices"))).toBe(
      "Example wartet auf ein Update, mit dem sie deine Geräte erreichen kann",
    );
    expect(waitingTitle("de", waits("updateTurn"))).toBe(
      "Example wartet darauf, mit dem Update an die Reihe zu kommen",
    );
    expect(waitingTitle("de", waits("goBackTurn"))).toBe(
      "Example wartet darauf, mit der Rückkehr zur vorherigen Version an die Reihe zu kommen",
    );
  });

  it("keeps the text from a home that sends no waiting code", () => {
    const waiting = app("waiting", {
      since,
      waitingFor: "Waiting for its data to come back",
    });
    expect(appStatus("de", waiting).reason).toBe(waiting.run?.waitingFor);
  });

  it("says what turning it off takes away", () => {
    expect(turningOffWords("de", app("running"), 2)).toBe(
      "Ihre Karte verschwindet von „Zuhause“, und ihre Kacheln „Stimmungen“ verschwinden aus allen Räumen, und ihre 2 Geräte gehen offline, und Fernbedienungen und Automationen können sie nicht nutzen, bis du sie wieder einschaltest. Ihre Daten bleiben erhalten.",
    );
  });

  it("words needs attention's lines for it in German", () => {
    const clock = homeClock({ language: "de" });
    expect(
      appAttentionText(
        "de",
        clock,
        app("running", {
          since,
          update: { stage: "wentBack", from: "0.11.0", triesAgain: false },
        }),
      ),
    ).toBe("Version 0.11.0 ist nicht gestartet, daher läuft wieder 0.10.0");
    const waiting = app("running");
    expect(
      waitingAttentionText("de", waiting, {
        id: "w",
        version: "0.11.0",
        build: "b",
        needs: [{ id: "devices.control:light" }],
      } as unknown as NonNullable<AppInfo["waiting"]>),
    ).toBe("0.11.0 wartet: Sie braucht „Deine Lichter steuern“");
  });
});
