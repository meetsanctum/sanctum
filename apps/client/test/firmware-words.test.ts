import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import { firmwareStatus, updateButton, whyNot } from "../src/device-firmware";
import { firmwareWords } from "../src/firmware-words";
import { light } from "./settings-devices-fixtures";

// A device's firmware in German: every entry worded, an update's progress
// and time left in one sentence, and how long ago it was updated.

const now = Date.parse("2026-10-30T12:00:00Z");

const withFirmware = (firmware: Partial<NonNullable<DeviceInfo["firmware"]>>) =>
  ({
    ...light("a", "Office light"),
    firmware: {
      version: "1.0",
      state: "current",
      updatable: true,
      sleeps: false,
      progress: null,
      remainingSeconds: null,
      problem: null,
      startedAt: null,
      endedAt: null,
      checkedAt: null,
      ...firmware,
    },
  }) as DeviceInfo;

describe("a device's firmware in German", () => {
  it("words every entry", () => {
    expect(untranslatedEntries(firmwareWords.en, firmwareWords.de)).toEqual([]);
  });

  it("says an update's progress and how long it has left", () => {
    const updating = withFirmware({
      state: "updating",
      progress: 34.6,
      remainingSeconds: 3000,
    });
    expect(firmwareStatus("de", updating, [], undefined, now)?.text).toBe(
      "Wird aktualisiert · 34 % · noch etwa 50 Minuten",
    );
    expect(
      firmwareStatus(
        "de",
        withFirmware({ state: "current", endedAt: "2026-10-30T09:00:00Z" }),
        [],
        undefined,
        now,
      )?.text,
    ).toBe("Vor 3 Stunden aktualisiert");
    expect(
      firmwareStatus(
        "de",
        withFirmware({ state: "failed", problem: "Es antwortet nicht." }),
        [],
        undefined,
        now,
      )?.text,
    ).toBe("Das Update wurde nicht abgeschlossen: Es antwortet nicht.");
    expect(
      firmwareStatus(
        "de",
        withFirmware({}),
        [],
        { kind: "probed", answeredInMs: 2345 },
        now,
      )?.text,
    ).toBe("Verbunden, hat in 2,3 Sekunden geantwortet");
  });

  it("names its button and why a check can't run", () => {
    expect(updateButton("de", withFirmware({ state: "failed" }), [])).toEqual({
      label: "Erneut versuchen",
      disabled: false,
    });
    expect(whyNot("de", withFirmware({ updatable: false }), "update")).toBe(
      "Dafür werden keine Updates angeboten",
    );
  });
});
