import type { AppInfo, AppRun, AppState } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it } from "vitest";

import { awayWays, awayWords } from "../src/add-devices-choose";
import { appWordsOf } from "../src/app-status-words";
import {
  appsUpdatingNow,
  forgetAppsUpdating,
  seeApps,
} from "../src/apps-updating";
import { appsNotRunning, needingAttention } from "../src/attention";
import { appWordOf, tilesOf } from "../src/device-tiles";
import { lightsStatus } from "../src/lights-card";
import { device, light, places } from "./device-tiles-fixtures";

// What the screens say while apps update together after the system's own
// update: each app's word on its devices and their categories, nothing in
// Needs attention, how far the update has got, and Add devices' ways kept
// in place while their apps come back.

const since = "2026-12-01T16:53:25.000Z";
const turn = "Waiting for its turn to update";

function app(
  id: string,
  name: string,
  state: AppState,
  run?: AppRun,
  more: Partial<AppInfo> = {},
): AppInfo {
  return {
    id,
    name,
    version: "0.10.0",
    icon: null,
    pages: [],
    permissions: [],
    requests: [],
    state,
    ...(run ? { run } : {}),
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
    ...more,
  };
}

const restarting = { stage: "updating", to: "0.10.0" } as const;
const zigbeeWaits = app(
  "sanctum.zigbee",
  "Zigbee",
  "waiting",
  { since, waitingFor: turn, update: restarting },
  { adds: { joins: true } },
);
const zigbeeRuns = app(
  "sanctum.zigbee",
  "Zigbee",
  "running",
  { since },
  { adds: { joins: true } },
);
const esphomeWaits = app(
  "sanctum.esphome",
  "ESPHome",
  "waiting",
  { since, waitingFor: turn, update: { stage: "updating", to: "0.12.0" } },
  { version: "0.11.2", adds: { finds: true } },
);
const assistantWaits = app(
  "sanctum.assistant",
  "Assistant",
  "waiting",
  { since, waitingFor: turn, update: { stage: "updating", to: "0.5.1" } },
  { version: "0.5.0" },
);

const offlineLight = (id: string, name: string) =>
  device(id, name, "living", [light({ on: true, brightness: 80 })], "offline");

describe("devices while their app restarts", () => {
  it("say what their app is doing rather than Offline", () => {
    const tiles = tilesOf(
      [offlineLight("ceiling", "Ceiling")],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits]),
    );
    expect(tiles.map((tile) => tile.status)).toEqual(["Restarting"]);
    expect(appWordOf(tiles)).toBe("Restarting");
    expect(lightsStatus(tiles).value).toBe("Restarting");
  });

  it("stay Offline when their app runs, or someone turned it off", () => {
    const words = appWordsOf([
      zigbeeRuns,
      { ...zigbeeRuns, id: "test.off", state: "off" },
    ]);
    expect(words.size).toBe(0);
    const tiles = tilesOf(
      [offlineLight("ceiling", "Ceiling")],
      places,
      new Map(),
      Date.now(),
      words,
    );
    expect(lightsStatus(tiles).value).toBe("Offline");
    expect(appWordOf(tiles)).toBeUndefined();
  });

  it("let a category say Updating over Restarting where their apps differ", () => {
    const tiles = tilesOf(
      [
        offlineLight("ceiling", "Ceiling"),
        { ...offlineLight("lamp", "Lamp"), driver: "sanctum.esphome" },
      ],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits, esphomeWaits]),
    );
    expect(appWordOf(tiles)).toBe("Updating");
  });

  it("aren't something that needs attention, and nor are their apps", () => {
    const rooms = [{ id: "living", name: "Living room", floorId: null }];
    const waited = {
      ...zigbeeWaits,
      run: { ...zigbeeWaits.run!, attention: true as const },
    };
    expect(
      needingAttention([offlineLight("ceiling", "Ceiling")], rooms, [waited]),
    ).toEqual([]);
    expect(appsNotRunning([waited])).toEqual([]);
  });
});

describe("how far apps updating together have got", () => {
  afterEach(() => forgetAppsUpdating());

  it("counts the app under way, from the first", () => {
    seeApps([zigbeeWaits, esphomeWaits, assistantWaits]);
    const first = appsUpdatingNow();
    expect(first).toMatchObject({ at: 1, total: 3 });
    // Apps that bring devices first, then the rest.
    expect(first?.apps.map((each) => each.name)).toEqual([
      "ESPHome",
      "Zigbee",
      "Assistant",
    ]);

    seeApps([zigbeeRuns, esphomeWaits, assistantWaits]);
    expect(appsUpdatingNow()).toMatchObject({ at: 2, total: 3 });
    expect(appsUpdatingNow()?.apps[0]?.name).toBe("Zigbee");

    seeApps([zigbeeRuns]);
    expect(appsUpdatingNow()).toBeUndefined();
  });

  it("says nothing of one app updating alone", () => {
    seeApps([assistantWaits]);
    expect(appsUpdatingNow()).toBeUndefined();
  });
});

describe("Add devices while its apps come back", () => {
  it("keeps their ways, dimmed, and says what they wait for", () => {
    const away = awayWays([zigbeeWaits, esphomeWaits], [], [], []);
    const ways = [away.found!, ...away.joins];
    expect(ways).toEqual([
      { kind: "away", finds: true, name: "Devices found" },
      { kind: "away", finds: false, name: "Zigbee", word: "Restarting" },
    ]);
    expect(awayWords(ways, away)).toBe(
      "Apps are restarting after the update. These are back once ESPHome and Zigbee are running.",
    );
  });

  it("says only what's found waits once a radio is back", () => {
    const away = awayWays(
      [zigbeeRuns, esphomeWaits],
      ["sanctum.zigbee"],
      [],
      [],
    );
    const ways = [
      away.found!,
      { kind: "join", driver: "sanctum.zigbee", name: "Zigbee" } as const,
    ];
    expect(away.joins).toEqual([]);
    expect(awayWords(ways, away)).toBe(
      "Found devices show once ESPHome is running.",
    );
  });

  it("leaves one that needs someone to start it to the words that say so", () => {
    const failed = app(
      "sanctum.zigbee",
      "Zigbee",
      "failed",
      { since },
      { adds: { joins: true } },
    );
    const away = awayWays([failed], [], [], []);
    expect(away.joins).toEqual([]);
    expect(away.found).toBeUndefined();
  });
});
