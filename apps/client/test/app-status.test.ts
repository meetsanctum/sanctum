import type { AppInfo, AppRun, AppState } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { appDetail, appStatus } from "../src/app-status";
import { productName } from "../src/brand";

// An app's state as Apps' list and its own page say it, and the word a
// category of its devices takes.

const app = (state: AppState, run?: AppRun, version = "0.10.0"): AppInfo =>
  ({
    id: "sanctum.zigbee",
    name: "Zigbee",
    version,
    icon: null,
    pages: [],
    permissions: [],
    requests: [
      { id: "devices.register", needed: true },
      { id: "usb.zigbee", needed: true },
    ],
    state,
    ...(run ? { run } : {}),
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  }) as unknown as AppInfo;

const since = "2026-12-01T16:53:25.000Z";
const turn = {
  waitingFor: "Waiting for its turn to update",
  waitingCode: "updateTurn",
} as const;

describe("an app's status", () => {
  it.each([
    ["updateTurn", "Waiting for its turn to update"],
    ["goBackTurn", "Waiting for its turn to go back"],
    ["dataBack", "Waiting for its data to come back"],
    ["reachDevices", "Waiting for an update that lets it reach your devices"],
  ] as const)(
    "keeps the core's English reason for %s",
    (waitingCode, waitingFor) => {
      const withText = app("waiting", { since, waitingFor });
      const withCode = app("waiting", { since, waitingFor, waitingCode });
      expect(appStatus("en", withText).reason).toBe(waitingFor);
      expect(appStatus("en", withCode).reason).toBe(
        appStatus("en", withText).reason,
      );
    },
  );

  it("restarts after an update that brings the version it runs", () => {
    const update = { stage: "updating", from: "0.10.0", to: "0.10.0" } as const;
    expect(
      appStatus(
        "en",
        app("waiting", {
          since,
          ...turn,
          update: { ...update, queued: true },
        }),
      ),
    ).toEqual({
      tone: "quiet",
      word: "Waiting",
      brief: "restarting",
      reason: "Restart queued",
    });
    expect(appStatus("en", app("starting", { since, update }))).toEqual({
      tone: "underWay",
      word: "Restarting",
      brief: "restarting",
      reason: "After the update",
    });
  });

  it("updates to a new version, saying which", () => {
    const update = { stage: "updating", from: "0.5.0", to: "0.5.1" } as const;
    const waiting = app(
      "waiting",
      { since, ...turn, update: { ...update, queued: true } },
      "0.5.1",
    );
    expect(appStatus("en", waiting)).toMatchObject({
      word: "Waiting",
      brief: "updating",
      reason: "Update to 0.5.1 queued",
    });
    expect(
      appStatus("en", app("starting", { since, update }, "0.5.1")),
    ).toMatchObject({
      tone: "underWay",
      word: "Updating",
      reason: "To 0.5.1",
    });
  });

  it("shows the target version when the current version is unknown", () => {
    const update = { stage: "updating", to: "0.5.1" } as const;
    expect(
      appStatus("en", app("starting", { since, update }, "0.5.1")),
    ).toMatchObject({
      word: "Updating",
      reason: "To 0.5.1",
    });
  });

  it("says why it isn't running, with a dot for each", () => {
    expect(
      appStatus(
        "en",
        app("failed", { since, failures: 5, lastFailure: "out_of_memory" }),
      ),
    ).toEqual({
      tone: "wrong",
      word: "Not running",
      brief: "notRunning",
      reason:
        "Stopped after 5 failures in 10 minutes. The last time, it ran out of memory.",
    });
    expect(appStatus("en", app("stopped", { since }))).toMatchObject({
      tone: "wrong",
      reason: `It didn't stop cleanly, so it starts again when ${productName} restarts`,
    });
    expect(
      appStatus(
        "en",
        app("waiting", {
          since,
          waitingFor: "Waiting for Zigbee2MQTT",
          ownWait: true,
        }),
      ),
    ).toMatchObject({
      tone: "quiet",
      word: "Waiting",
      reason: "Waiting for Zigbee2MQTT",
    });
    expect(appStatus("en", app("paused")).reason).toMatch(/^Needs “/);
    expect(appStatus("en", app("off"))).toEqual({
      tone: "quiet",
      word: "Off",
      brief: "off",
    });
  });

  it("counts its restarts from the second", () => {
    expect(appStatus("en", app("restarting", { since, failures: 1 }))).toEqual({
      tone: "underWay",
      word: "Restarting",
      brief: "restarting",
    });
    expect(
      appStatus("en", app("restarting", { since, failures: 3 })).reason,
    ).toBe("Third time in 10 minutes");
  });

  it("shows its version under its name while it simply runs", () => {
    expect(appStatus("en", app("running", { since }))).toEqual({
      tone: "running",
      word: "Running",
      brief: "running",
    });
    expect(appDetail("en", app("running", { since }))).toBe("Version 0.10.0");
    expect(appDetail("en", app("off"))).toBe("Version 0.10.0");
    expect(appDetail("en", app("stopped", { since }))).toMatch(
      /^It didn't stop/,
    );
  });
});
