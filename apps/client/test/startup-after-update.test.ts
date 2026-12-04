import type { AppInfo, AppRun, AppState } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { awayWays, awayWords } from "../src/add-devices-choose";
import { appTileWord, appWordsOf } from "../src/app-status";
import {
  answerWithinMs,
  appsNotRunning,
  needingAttention,
} from "../src/attention";
import { appWordOf, tilesOf } from "../src/device-tiles";
import { lightsStatus } from "../src/lights-card";
import { device, light, places } from "./device-tiles-fixtures";

// What the screens say while apps update together after the system's own
// update: each app's word on its devices and their categories, nothing in
// Needs attention, how far the update has got, and Add devices' ways kept
// in place while their apps come back.

const since = "2026-12-01T16:53:25.000Z";
const turn = {
  waitingFor: "Waiting for its turn to update",
  waitingCode: "updateTurn",
} as const;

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

const restarting = {
  stage: "updating",
  from: "0.10.0",
  to: "0.10.0",
} as const;
const zigbeeWaits = app(
  "sanctum.zigbee",
  "Zigbee",
  "waiting",
  { since, ...turn, update: { ...restarting, queued: true } },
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
  {
    since,
    ...turn,
    update: { stage: "updating", from: "0.11.2", to: "0.12.0", queued: true },
  },
  { version: "0.11.2", adds: { finds: true } },
);
const offlineLight = (id: string, name: string) =>
  device(id, name, "living", [light({ on: true, brightness: 80 })], "offline");

describe("devices while their app restarts", () => {
  it("say what their app is doing rather than Offline", () => {
    const tiles = tilesOf(
      "en",
      [offlineLight("ceiling", "Ceiling")],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits]),
    );
    expect(tiles.map((tile) => tile.status)).toEqual(["Restarting"]);
    expect(appWordOf("en", tiles)).toBe("Restarting");
    expect(lightsStatus("en", tiles).value).toBe("Restarting");
  });

  it("don't answer before the core calls them offline, and say so", () => {
    const tiles = tilesOf(
      "en",
      [
        device(
          "ceiling",
          "Ceiling",
          "living",
          [light({ on: true, brightness: 80 })],
          "online",
        ),
      ],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits]),
    );
    expect(tiles.map((tile) => [tile.status, tile.disabled, tile.on])).toEqual([
      ["Restarting", true, false],
    ]);
    expect(lightsStatus("en", tiles).value).toBe("Restarting");
  });

  it("go on as they were while their app is down only moments", () => {
    const quiet = app(
      "sanctum.zigbee",
      "Zigbee",
      "restarting",
      { since, quiet: true },
      { adds: { joins: true } },
    );
    expect(appWordsOf([quiet]).size).toBe(0);
    expect(appTileWord("en", quiet)).toBeNull();
  });

  it("keeps the pairing status while its driver restarts", () => {
    const [tile] = tilesOf(
      "en",
      [{ ...offlineLight("ceiling", "Ceiling"), leftAt: since }],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits]),
    );
    expect(tile?.status).toBe("Not paired");
  });

  it("lists a starting app that needs attention for a dependency", () => {
    const waiting = {
      ...zigbeeWaits,
      run: {
        since,
        update: restarting,
        waitingFor: "Waiting for Zigbee2MQTT",
        ownWait: true as const,
        attention: true as const,
      },
    };
    expect(appsNotRunning("en", [waiting])).toEqual([waiting]);
  });

  it("lists a paused app even when its update is queued", () => {
    const paused = { ...zigbeeWaits, state: "paused" } as const;
    expect(appsNotRunning("en", [paused])).toEqual([paused]);
  });

  it("stay Offline when their app runs, or someone turned it off", () => {
    const words = appWordsOf([
      zigbeeRuns,
      { ...zigbeeRuns, id: "sanctum.example", state: "off" },
    ]);
    expect(words.size).toBe(0);
    const tiles = tilesOf(
      "en",
      [offlineLight("ceiling", "Ceiling")],
      places,
      new Map(),
      Date.now(),
      words,
    );
    expect(lightsStatus("en", tiles).value).toBe("Offline");
    expect(appWordOf("en", tiles)).toBeUndefined();
  });

  it("let a category say Updating over Restarting where their apps differ", () => {
    const tiles = tilesOf(
      "en",
      [
        offlineLight("ceiling", "Ceiling"),
        { ...offlineLight("lamp", "Lamp"), driver: "sanctum.esphome" },
      ],
      places,
      new Map(),
      Date.now(),
      appWordsOf([zigbeeWaits, esphomeWaits]),
    );
    expect(appWordOf("en", tiles)).toBe("Updating");
  });

  it("shows a driver update in German on the device tile and Lights summary", () => {
    const tiles = tilesOf(
      "de",
      [{ ...offlineLight("lamp", "Lamp"), driver: esphomeWaits.id }],
      places,
      new Map(),
      Date.now(),
      appWordsOf([esphomeWaits]),
    );
    expect(tiles[0]?.status).toBe("Wird aktualisiert");
    expect(lightsStatus("de", tiles).value).toBe("Wird aktualisiert");
  });

  it("give a driver that just started a minute for its devices to answer", () => {
    const rooms = [{ id: "living", name: "Living room", floorId: null }];
    const started = Date.parse(since);
    const offline = [offlineLight("ceiling", "Ceiling")];
    expect(
      needingAttention("en", offline, rooms, [zigbeeRuns], started + 15_000),
    ).toEqual([]);
    expect(
      needingAttention(
        "en",
        offline,
        rooms,
        [zigbeeRuns],
        started + answerWithinMs,
      ).map((each) => each.device.name),
    ).toEqual(["Ceiling"]);
  });

  it("aren't something that needs attention, and nor are their apps", () => {
    const rooms = [{ id: "living", name: "Living room", floorId: null }];
    const waited = {
      ...zigbeeWaits,
      run: { ...zigbeeWaits.run!, attention: true as const },
    };
    expect(
      needingAttention("en", [offlineLight("ceiling", "Ceiling")], rooms, [
        waited,
      ]),
    ).toEqual([]);
    expect(appsNotRunning("en", [waited])).toEqual([]);
  });
});

describe("apps' tiles and cards while their apps come back", () => {
  it("say what the app is doing, as its devices do", () => {
    const moods = app("sanctum.moods", "Moods", "waiting", {
      since,
      ...turn,
      update: { ...restarting, queued: true },
    });
    expect(appTileWord("en", moods)).toBe("Restarting");
    expect(
      appTileWord("en", {
        ...moods,
        state: "starting",
        run: { since, update: restarting },
      }),
    ).toBe("Restarting");
  });

  it("say Not running for one that needs someone, and nothing while it runs", () => {
    expect(
      appTileWord("en", app("sanctum.moods", "Moods", "failed", { since })),
    ).toBe("Not running");
    expect(
      appTileWord("en", app("sanctum.moods", "Moods", "running", { since })),
    ).toBeNull();
    expect(appTileWord("en", app("sanctum.moods", "Moods", "off"))).toBe("Off");
  });
});

describe("Add devices while its apps come back", () => {
  it("keeps their ways, dimmed, and says what they wait for", () => {
    const away = awayWays("en", [zigbeeWaits, esphomeWaits], [], [], []);
    const ways = [away.found!, ...away.joins];
    expect(ways).toEqual([
      { kind: "away", finds: true, name: "Devices found", word: "Updating" },
      {
        kind: "away",
        finds: false,
        driver: zigbeeWaits.id,
        name: "Zigbee",
        word: "Restarting",
      },
    ]);
    expect(awayWords("en", ways, away)).toBe(
      "Apps are restarting after the update. These are back once ESPHome and Zigbee are running.",
    );
  });

  it("says only what's found waits once a radio is back", () => {
    const away = awayWays(
      "en",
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
    expect(awayWords("en", ways, away)).toBe(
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
    const away = awayWays("en", [failed], [], [], []);
    expect(away.joins).toEqual([]);
    expect(away.found).toBeUndefined();
  });

  it("names only the dimmed radio when discovery is available", () => {
    const away = awayWays(
      "en",
      [zigbeeWaits, esphomeWaits],
      [],
      ["sanctum.example"],
      [],
    );
    const found = { kind: "found", count: 0, listed: 0 } as const;
    expect(awayWords("en", [found, ...away.joins], away)).toBe(
      "The dimmed choices are back once Zigbee is running.",
    );
  });
});
