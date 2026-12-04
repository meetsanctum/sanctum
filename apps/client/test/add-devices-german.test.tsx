// @vitest-environment jsdom
import type { AppInfo, JoinedDevice } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { expect, it } from "vitest";

import { AddDevices } from "../src/add-devices";
import { stageText } from "../src/add-devices-cards";
import { noWayWords } from "../src/add-devices-choose";
import { de } from "../src/add-devices-words.de";
import { en } from "../src/add-devices-words.en";
import { appStateWords } from "../src/app-state-words";
import { endedWords } from "../src/device-asking";
import { placeOf, someNames } from "../src/setup-guide";
import { core, example, live, page, root, way } from "./add-devices-support";
import { germanProblems } from "./german-smoke";
import { office, zigbee } from "./settings-devices-fixtures";

// Adding devices in German: every entry worded, what its helpers say, and
// the page of devices found marked as German for a screen reader.

it("words every entry in German", () => {
  // An app's name with why it gave up, which the app's state words.
  expect(untranslatedEntries(en, de, ["7 8."])).toEqual([]);
});

it("preserves hashes in app names alongside counts", () => {
  expect(en.offer.found("Home #1", 2)).toBe("2 Home #1 devices found");
  expect(en.offer.lead("Home #1", 2)).toBe("2 Home #1 devices were found");
  expect(de.offer.found("Home #1", 2)).toBe("2 Home #1-Geräte gefunden");
  expect(de.offer.lead("Home #1", 2)).toBe("2 Home #1-Geräte wurden gefunden");
  expect(appStateWords.en.pausesLater(2, "Home #1")).toBe(
    "Turning these off later pauses Home #1.",
  );
  expect(appStateWords.en.staysAndPausesLater(1, "Home #1")).toBe(
    "Everything it may do now stays as it is. Turning this off later pauses Home #1.",
  );
});

it("says in German how adding ended and what a device's card shows", () => {
  expect(endedWords("de", "adding", "wrong", null)).toBe(
    "Zu viele falsche Antworten. Füge es erneut hinzu, wenn du so weit bist.",
  );
  expect(endedWords("de", "repairing", "stopped", "Zigbee")).toBe(
    "Zigbee wurde beendet, deshalb wurde auch die Reparatur beendet. Versuch es erneut.",
  );
  const joined = { stage: "failed" } as JoinedDevice;
  expect(stageText("de", joined)).toBe("Gerät konnte nicht beitreten");
});

it("says in German that no app adds devices", () => {
  const off: AppInfo = { ...zigbee, state: "off" };
  expect(noWayWords("de", [off])).toEqual({
    title: "Keine App, die Geräte hinzufügt, läuft",
    line: "Zigbee ist aus. Schalte sie in „Apps“ ein.",
    needsSomeone: true,
  });
  expect(noWayWords("de", [])).toMatchObject({
    title: "Keine App in diesem Zuhause fügt bisher Geräte hinzu",
  });
});

it("says what a driver is waiting for when there are no ways to add devices", () => {
  const waiting: AppInfo = {
    ...zigbee,
    state: "waiting",
    run: {
      since: "2026-12-01T16:53:25Z",
      waitingFor: { code: "own", words: "Waiting for Zigbee2MQTT" },
    },
  };
  expect(noWayWords("de", [waiting]).line).toMatch(
    /^Zigbee wartet: Waiting for Zigbee2MQTT\./,
  );
});

it("writes rooms and coordinates as German does", () => {
  expect(someNames("de", ["Kitchen", "Office", "Hall", "Bath", "Attic"])).toBe(
    "Kitchen, Office, Hall und 2 weitere",
  );
  expect(placeOf("de", { latitude: 46.9481, longitude: 7.4474 })).toBe(
    "46,95° N, 7,45° O",
  );
});

it("shows the devices found in German", async () => {
  await act(async () =>
    root.render(
      <LanguageProvider language="de">
        <AddDevices
          open
          onOpenChange={() => undefined}
          devices={core.devices}
          rooms={[office]}
          apps={[zigbee, example]}
          adding={core.adding}
          live={live}
          onChanged={() => undefined}
        />
      </LanguageProvider>,
    ),
  );
  expect(page().textContent).toContain("Was fügst du hinzu?");
  expect(document.querySelector("[role=dialog] h2[lang=de]")?.textContent).toBe(
    "Geräte hinzufügen",
  );
  await way("Gefundene Geräte");
  const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
  expect(dialog.querySelector("h2[lang=de]")?.textContent).toBe(
    "Gefundene Geräte",
  );
  expect(page().getAttribute("lang")).toBe("de");
  expect(dialog.textContent).toContain("Deins ist nicht dabei?");
  expect(
    dialog.querySelector('button[aria-label="Zurück zu „Geräte hinzufügen“"]'),
  ).not.toBeNull();
  expect(
    dialog.querySelector('button[aria-label="Kitchen sensor hinzufügen"]')
      ?.textContent,
  ).toBe("Hinzufügen");
  expect(germanProblems(dialog)).toEqual([]);
});
