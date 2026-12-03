import type { ActivityCaused } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { expect, it } from "vitest";

import { triggerWords } from "../src/activity/actors";
import { dayHeading } from "../src/activity/data";
import { lastChangeWords } from "../src/activity/device-entries";
import { deviceEntryWords } from "../src/activity/device-words";
import { activityWords } from "../src/activity/entries";
import { logWords } from "../src/activity/log-words";
import { setupEntryWords } from "../src/activity/setup-words";
import { entry } from "./activity-fixtures";

// The activity log in German: every entry worded, and entries of each kind
// as they read in a device's list and the home's.

const clock = homeClock({ timeZone: "Europe/Zurich", language: "de" });

it("words every entry in German", () => {
  // Names, figures and punctuation around them, the same in both.
  expect(
    untranslatedEntries(logWords.en, logWords.de, ["System", "7, 8", "7"]),
  ).toEqual([]);
  expect(untranslatedEntries(deviceEntryWords.en, deviceEntryWords.de)).toEqual(
    [],
  );
  expect(
    untranslatedEntries(setupEntryWords.en, setupEntryWords.de, [
      "7.",
      "Version 7",
      "„7“",
    ]),
  ).toEqual([]);
});

it("says what a command did, with the device's name in the home's list", () => {
  expect(activityWords("de", clock, entry(), "device")).toEqual({
    title: "Eingeschaltet mit 80\u00a0%",
    detail: "Alex",
    problem: false,
  });
  expect(activityWords("de", clock, entry(), "home").title).toBe(
    "Lamp: Eingeschaltet mit 80\u00a0%",
  );
  expect(
    activityWords(
      "de",
      clock,
      entry({ outcome: "failed", reason: "no_answer" }),
      "home",
    ).title,
  ).toBe("Lamp: Einschalten fehlgeschlagen, keine Antwort");
  expect(lastChangeWords("de", clock, entry())).toBe(
    "Alex hat es um 22:52 eingeschaltet",
  );
});

it("words who did it, what started a run and what it led to", () => {
  const morning = { kind: "workflow" as const, id: "m", name: "Morgen" };
  const trigger = { piece: "time", app: null, time: "07:00" };
  const run = { entry: "r", workflow: "m", name: "Morgen", app: null, trigger };
  const ran = entry({ action: "workflow.run", who: morning, run });
  expect(activityWords("de", clock, ran).detail).toBe("Um 07:00");
  expect(activityWords("de", clock, entry({ who: morning, run })).detail).toBe(
    "Morgen, um 07:00",
  );
  const noMotion = {
    piece: "noMotion",
    app: null,
    place: "Büro",
    forMinutes: 5,
  };
  expect(triggerWords("de", clock, noMotion, ran.at)).toBe(
    "5 Min. keine Bewegung in Büro",
  );
  const press = entry({
    action: "device.press",
    detail: { action: "double" },
    caused: {
      runs: [{ type: "workflow", id: "m", name: "Morgen", gone: false }],
      apps: [],
      devices: [
        { type: "device", id: "a", name: "A", gone: false },
        { type: "device", id: "b", name: "B", gone: false },
      ],
      failed: 1,
    },
  });
  expect(activityWords("de", clock, press, "home")).toMatchObject({
    title: "Lamp: Zweimal drücken",
    detail: "Morgen ausgeführt, 2 Geräte geändert, 1 hat nicht geantwortet",
  });
});

it("words setup and the system, and heads days", () => {
  const room = entry({
    action: "room.add",
    subject: { type: "room", id: "office", name: "Büro", gone: false },
  });
  expect(activityWords("de", clock, room).title).toBe("Raum Büro hinzugefügt");
  const updated = { version: "0.3.0", outcome: "updated" };
  expect(
    activityWords("de", clock, entry({ action: "update.end", detail: updated }))
      .title,
  ).toBe("Auf 0.3.0 aktualisiert");
  const now = Date.parse("2026-10-31T12:00:00Z");
  expect(dayHeading("de", clock, Date.parse("2026-10-29T10:00:00Z"), now)).toBe(
    "Donnerstag, 29. Oktober",
  );
});

it("matches the German verb to the number of apps that acted on a press", () => {
  const app = {
    type: "app",
    id: "sanctum.example",
    name: "Beispiel",
    gone: false,
  } as const;
  const devices = [
    { type: "device", id: "lamp", name: "Lampe", gone: false },
  ] as const;
  const details = (apps: ActivityCaused["apps"]) =>
    activityWords(
      "de",
      clock,
      entry({
        action: "device.press",
        caused: { runs: [], apps, devices: [...devices], failed: 0 },
      }),
      "home",
    ).detail;

  expect(details([app])).toBe("Beispiel hat Lampe geändert");
  expect(
    details([
      app,
      { ...app, id: "sanctum.example.second", name: "Zweites Beispiel" },
    ]),
  ).toBe("Beispiel und Zweites Beispiel haben Lampe geändert");
});
