import type {
  CapabilityInfo,
  DeviceInfo,
  LightState,
  Places,
  SyncStatus,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  oneTilePerDevice,
  sectionsByRoom,
  sectionsOfRoom,
  switchesSummary,
} from "../src/device-tile-sections";
import { onCount, tilesOf } from "../src/device-tiles";
import { deviceTypeIcons } from "../src/device-type-icons";
import {
  climateMeasures,
  readingsOf,
  readingsText,
  sensorReadings,
} from "../src/readings";
import {
  climate,
  device,
  light,
  motionCapability,
  places,
  plug,
  reading,
  remote,
} from "./device-tiles-fixtures";

const roomSections = (devices: DeviceInfo[], home: Places) =>
  sectionsByRoom("en", tilesOf("en", devices, home), home);

describe("sectionsByRoom", () => {
  it("puts tiles in their rooms' order, sorted by name, with devices without a room last", () => {
    const sections = roomSections(
      [
        device("a", "Pantry", null, [light({ on: false })]),
        device("b", "Kettle", "kitchen", [plug("switch", false)]),
        device("c", "Floor lamp", "living", [light({ on: false })]),
        device("d", "Ceiling light", "living", [light({ on: false })]),
        device("e", "Lamp", "attic", [light({ on: false })]),
      ],
      places,
    );
    expect(
      sections.map((section) => [
        section.title,
        section.tiles.map((tile) => tile.name),
      ]),
    ).toEqual([
      ["Living room", ["Ceiling light", "Floor lamp"]],
      ["Kitchen", ["Kettle"]],
      ["No room", ["Lamp", "Pantry"]],
    ]);
  });

  it("names each switch of a device that has several", () => {
    const [section] = roomSections(
      [
        device("a", "Hall switch", "living", [
          plug("l1", true),
          plug("l2", false),
        ]),
      ],
      places,
    );
    expect(section!.tiles.map((tile) => [tile.name, tile.look])).toEqual([
      ["Hall switch l1", "on"],
      ["Hall switch l2", "off"],
    ]);
  });

  it("shows a lit light in its colour with its brightness", () => {
    const [section] = roomSections(
      [
        device("a", "Ceiling light", "living", [
          light({ on: true, brightness: 80 }),
        ]),
      ],
      places,
    );
    expect(section!.tiles[0]).toMatchObject({
      status: "80%",
      on: true,
      look: "lit",
      colour: "#ffcfa3",
    });
  });

  it("says when a device is offline, unknown or not responding", () => {
    const [section] = roomSections(
      [
        device("a", "Away", "living", [light({ on: true })], "offline"),
        device("b", "New", "living", [light(null)]),
        device("c", "Stuck", "living", [light({ on: true }, "conflict")]),
      ],
      places,
    );
    expect(
      section!.tiles.map((tile) => [tile.name, tile.status, tile.disabled]),
    ).toEqual([
      ["Away", "Offline", true],
      ["New", "Unknown", false],
      ["Stuck", "Not responding", false],
    ]);
  });

  it("shows a command still on its way as it will be, and what waits for a light to turn on", () => {
    const waiting = (
      observed: LightState,
      desired: Partial<LightState>,
      sync: SyncStatus,
    ): CapabilityInfo =>
      ({
        ...light({ ...observed, ...desired }, sync),
        observed,
        desired,
      }) as CapabilityInfo;
    const [section] = roomSections(
      [
        device("a", "A", "living", [
          waiting({ on: false, brightness: 60 }, { on: true }, "pending"),
        ]),
        device("b", "B", "living", [
          waiting({ on: true, brightness: 60 }, { on: false }, "pending"),
        ]),
        device("c", "C", "living", [
          waiting({ on: true, brightness: 60 }, { brightness: 40 }, "pending"),
        ]),
        device("d", "D", "living", [
          waiting({ on: false, brightness: 60 }, { brightness: 40 }, "held"),
        ]),
        device("e", "E", "living", [
          waiting(
            { on: false, brightness: 60 },
            { colorMode: "color", hue: 120, saturation: 80 },
            "held",
          ),
        ]),
      ],
      places,
    );
    expect(section!.tiles.map((tile) => [tile.name, tile.status])).toEqual([
      ["A", "60%"],
      ["B", "Off"],
      ["C", "40%"],
      ["D", "Off · 40% when on"],
      ["E", "Off · new colour when on"],
    ]);
  });

  it("lets a light that reports its brightness dim, and nothing else", () => {
    const fixed: CapabilityInfo = {
      id: "light",
      kind: "light",
      features: { brightness: false, colorTemperature: null, color: false },
      state: { on: true },
      observed: { on: true },
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    };
    const [section] = roomSections(
      [
        device("a", "Dims", "living", [light({ on: false, brightness: 30 })]),
        device("b", "Fixed", "living", [fixed]),
        device("c", "Plug", "living", [plug("switch", true)]),
      ],
      places,
    );
    expect(
      section!.tiles.map((tile) => [tile.name, tile.dims, tile.status]),
    ).toEqual([
      ["Dims", true, "Off"],
      ["Fixed", false, "On"],
      ["Plug", false, "On"],
    ]);
  });
});

describe("an appliance's tile", () => {
  const as = (type: DeviceInfo["type"], on = true): DeviceInfo => ({
    ...device("a", "Kitchen thing", "living", [plug("power", on)]),
    type,
    shownAs: type,
    ownType: "plug",
  });
  const tileOf = (each: DeviceInfo) => tilesOf("en", [each], places)[0]!;

  it("switches with its own icon, White while on, as a fan", () => {
    const fan = tileOf(as("fan"));
    expect(fan.icon).toBe(deviceTypeIcons.fan);
    expect(fan.opensPage).toBeUndefined();
    expect([fan.look, fan.status]).toEqual(["on", "On"]);
  });

  it("opens its page for a machine a tap must not cut short, still White while on", () => {
    const washer = tileOf(as("washing-machine"));
    expect(washer.icon).toBe(deviceTypeIcons["washing-machine"]);
    expect(washer.opensPage).toBe(true);
    expect(washer.look).toBe("on");
  });

  it("opens its page and never turns White for what stays on", () => {
    const fridge = tileOf(as("fridge"));
    expect(fridge.opensPage).toBe(true);
    expect([fridge.on, fridge.look, fridge.status]).toEqual([
      true,
      "off",
      "On",
    ]);
    expect(tileOf(as("fridge", false)).status).toBe("Off");
  });

  it("is faded while it is off, as an offline tile is, and still opens", () => {
    const off = tileOf(as("fridge", false));
    expect([off.faded, off.disabled, off.opensPage]).toEqual([
      true,
      false,
      true,
    ]);
    expect(tileOf(as("fridge")).faded).toBeUndefined();
    expect(tileOf(as("fan", false)).faded).toBeUndefined();
    expect(
      tileOf({ ...as("fridge", false), availability: "offline" }).faded,
    ).toBeUndefined();
  });

  it("never counts among what is on, on Switches' summary or anywhere", () => {
    const devices = [
      { ...as("fridge"), id: "fridge" },
      { ...as("router"), id: "router" },
      { ...as("fan"), id: "fan" },
      { ...as("plug", false), id: "plug" },
    ];
    const tiles = tilesOf("en", devices, places);
    expect(onCount(tiles, devices)).toBe(1);
    expect(
      switchesSummary("en", tiles, devices).map((each) => each.status),
    ).toEqual(["1 on"]);
    const fridgeOnly = devices.slice(0, 1);
    expect(
      switchesSummary("en", tilesOf("en", fridgeOnly, places), fridgeOnly).map(
        (each) => each.status,
      ),
    ).toEqual(["Off"]);
  });

  it("looks and acts the same where its driver says what it is", () => {
    const fridge = tileOf({
      ...as("fridge"),
      shownAs: null,
      ownType: "fridge",
    });
    expect(fridge.icon).toBe(deviceTypeIcons.fridge);
    expect([fridge.opensPage, fridge.look]).toEqual([true, "off"]);
  });

  it("keeps its icon and page while it is offline", () => {
    const fridge = tileOf({ ...as("fridge"), availability: "offline" });
    expect([fridge.icon, fridge.opensPage, fridge.disabled]).toEqual([
      deviceTypeIcons.fridge,
      true,
      true,
    ]);
  });

  it("is a plug's or a switch's own, with no icon of its own, for a plug or a switch", () => {
    expect(tileOf(as("plug")).icon).toBeUndefined();
    expect(tileOf({ ...as("switch"), ownType: "switch" }).icon).toBeUndefined();
  });
});

describe("a remote's tile", () => {
  it("is idle, and shows a press while it lasts, White like a switch that is on", () => {
    const devices = [remote("button", "Office button", "living")];

    expect(tilesOf("en", devices, places)).toEqual([
      expect.objectContaining({
        key: "button/button",
        kind: "button",
        status: "Idle",
        look: "off",
        on: false,
        dims: false,
      }),
    ]);
    expect(
      tilesOf("en", devices, places, new Map([["button/button", "double"]])),
    ).toEqual([
      expect.objectContaining({ status: "Double press", look: "on" }),
    ]);
    expect(
      tilesOf(
        "en",
        [
          device(
            "b",
            "Away",
            null,
            remote("x", "", null).capabilities,
            "offline",
          ),
        ],
        places,
      ),
    ).toEqual([expect.objectContaining({ status: "Offline", disabled: true })]);
  });

  it("says not paired for one its network no longer has", () => {
    const [left] = [
      {
        ...device(
          "b",
          "Away",
          null,
          remote("x", "", null).capabilities,
          "offline",
        ),
        leftAt: "2026-10-31T12:00:00.000Z",
      },
    ];
    expect(tilesOf("en", [left!], places)).toEqual([
      expect.objectContaining({ status: "Not paired", disabled: true }),
    ]);
  });
});

describe("a device with several buttons", () => {
  it("has a tile for each, named by its button", () => {
    const [left, right] = ["left", "right"].map((id) => ({
      ...remote("x", "", null).capabilities[0]!,
      id,
    }));
    expect(
      tilesOf(
        "en",
        [device("wall", "Hall switch", "living", [left!, right!])],
        places,
        new Map([["wall/right", "single"]]),
      ).map((tile) => [tile.key, tile.name, tile.status]),
    ).toEqual([
      ["wall/left", "Hall switch left", "Idle"],
      ["wall/right", "Hall switch right", "Single press"],
    ]);
  });
});

describe("sectionsOfRoom", () => {
  it("groups a room's tiles by category, lights first", () => {
    const devices = [
      device("a", "TV plug", "living", [plug("switch", true)]),
      device("b", "Floor lamp", "living", [light({ on: false })]),
      device("c", "Kettle", "kitchen", [plug("switch", false)]),
      remote("d", "Living room button", "living"),
    ];
    const tiles = tilesOf("en", devices, places).filter(
      (tile) => tile.roomId === "living",
    );
    expect(
      sectionsOfRoom("en", tiles, devices).map((section) => [
        section.title,
        section.tiles.map((tile) => tile.name),
      ]),
    ).toEqual([
      ["Lights", ["Floor lamp"]],
      ["Switches", ["TV plug"]],
      ["Buttons", ["Living room button"]],
    ]);
  });
});

describe("a device with nothing Sanctum can use", () => {
  const purifier = (
    roomId: string | null,
    availability: DeviceInfo["availability"] = "online",
  ): DeviceInfo => ({
    ...device("p", "Unknown device", roomId, [], availability),
    driverName: "STARKVIND air purifier",
  });

  it("has one tile of its own, which says what its driver calls it", () => {
    expect(tilesOf("en", [purifier("living")], places)).toEqual([
      {
        key: "p/",
        deviceId: "p",
        capabilityId: "",
        kind: "unknown",
        roomId: "living",
        name: "Unknown device",
        status: "STARKVIND air purifier",
        look: "off",
        on: false,
        dims: false,
        disabled: false,
      },
    ]);
  });

  it("says when it is offline or not paired any more, like any tile", () => {
    const [offline] = tilesOf("en", [purifier(null, "offline")], places);
    expect(offline).toMatchObject({ status: "Offline", disabled: true });
    const [left] = tilesOf(
      "en",
      [{ ...purifier(null, "offline"), leftAt: "2026-10-31T12:00:00Z" }],
      places,
    );
    expect(left).toMatchObject({ status: "Not paired", disabled: true });
  });

  it("is last on its room's page, under no category", () => {
    const devices = [
      purifier("living"),
      device("b", "Floor lamp", "living", [light({ on: false })]),
      remote("d", "Living room button", "living"),
    ];
    const tiles = tilesOf("en", devices, places);
    const titles = (sections: { title: string; tiles: { name: string }[] }[]) =>
      sections.map((section) => [
        section.title,
        section.tiles.map((tile) => tile.name),
      ]);
    expect(titles(sectionsOfRoom("en", tiles, devices))).toEqual([
      ["Lights", ["Floor lamp"]],
      ["Buttons", ["Living room button"]],
      ["Unknown devices", ["Unknown device"]],
    ]);
    // A room with none has no such section.
    expect(
      sectionsOfRoom(
        "en",
        tiles.filter((tile) => tile.kind !== "unknown"),
        devices,
      ),
    ).toHaveLength(2);
  });
});

describe("a sensor's tile", () => {
  it("is one for its device, with what it reads now", () => {
    const tiles = tilesOf(
      "en",
      [climate("office", "living", 21.47, 48.4)],
      places,
    );

    expect(tiles).toEqual([
      expect.objectContaining({
        key: "office/temperature",
        kind: "sensor",
        name: "office sensor",
        status: "21.5° · 48%",
        readings: { temperature: 21.47, humidity: 48.4 },
        disabled: false,
      }),
    ]);
  });

  it("shows temperatures in the home's unit, and only what it reads", () => {
    const [tile] = tilesOf("en", [climate("office", "living", 21.5, null)], {
      ...places,
      home: { ...places.home, temperatureUnit: "fahrenheit" },
    });

    expect(tile?.status).toBe("70.7°");
  });

  it("says a sensor error ahead of what it reads well", () => {
    const wrong = (measure: "temperature" | "humidity") => ({
      ...reading(measure, null),
      readingError: true,
    });
    const tiles = (language: "en" | "de") =>
      tilesOf(
        language,
        [
          device("hall", "Hall sensor", "living", [
            wrong("temperature"),
            wrong("humidity"),
            reading("illuminance", 5),
          ]),
          device("attic", "Attic sensor", "living", [
            wrong("temperature"),
            wrong("humidity"),
          ]),
        ],
        places,
      );

    expect(tiles("en").map((tile) => [tile.status, tile.readings])).toEqual([
      ["Sensor error · 5 lx", { illuminance: 5 }],
      ["Sensor error", {}],
    ]);
    expect(tiles("de").map((tile) => tile.status)).toEqual([
      "Sensorfehler · 5 lx",
      "Sensorfehler",
    ]);
  });

  it("waits for its first reading, and says when it is offline", () => {
    const tiles = tilesOf(
      "en",
      [
        climate("bedroom", "living", null, null),
        climate("hall", "living", 19, 50, "offline"),
      ],
      places,
    );

    expect(tiles.map((tile) => [tile.status, tile.disabled])).toEqual([
      ["Waiting for a reading", false],
      ["Offline", true],
    ]);
    expect(tiles[1]?.readings).toBeUndefined();
  });

  it("shows a switch's failure on the grouped tile until it responds", () => {
    const fan = plug("fan", false);
    const temperature = reading("temperature", 21.5);
    for (const [sync, status] of [
      ["conflict", "Not responding"],
      ["synced", "21.5°"],
    ] as const) {
      const sensor: DeviceInfo = {
        ...device("sensor", "Temperature sensor", "living", [
          temperature,
          { ...fan, sync },
        ]),
        type: "sensor",
      };
      const grouped = oneTilePerDevice(tilesOf("en", [sensor], places), [
        sensor,
      ]);
      expect(grouped).toHaveLength(1);
      expect(grouped[0]?.tile).toMatchObject({ status, capabilityId: "fan" });
    }
  });

  it("says a sensor and a remote on a battery gone quiet haven't been heard from, not what they read days ago", () => {
    const now = Date.parse("2026-10-31T12:00:00Z");
    const quiet = {
      availability: "unknown" as const,
      lastSeenAt: "2026-10-27T09:10:00Z",
      battery: 6,
    };
    const tiles = tilesOf(
      "en",
      [
        { ...climate("hall", "living", 19, 50), ...quiet },
        { ...remote("button", "Office button", "living"), ...quiet },
      ],
      places,
      new Map(),
      now,
    );

    expect(tiles.map((tile) => [tile.name, tile.status])).toEqual([
      ["hall sensor", "Not heard from"],
      ["Office button", "Not heard from"],
    ]);
    expect(tiles[0]?.readings).toBeUndefined();
  });

  it("is in Environment, after switches and before buttons, on a room's page", () => {
    const devices = [
      climate("office", "living", 21.5, 48),
      device("lamp", "Lamp", "living", [light({ on: false })]),
    ];
    const sections = sectionsOfRoom(
      "en",
      tilesOf("en", devices, places),
      devices,
    );

    expect(sections.map((section) => section.title)).toEqual([
      "Lights",
      "Environment",
    ]);
  });
});

describe("what sensors read", () => {
  it("is each measure's value, or its lowest and highest across them", () => {
    expect(
      readingsText("en", [{ temperature: 21.5, humidity: 48 }], "celsius"),
    ).toBe("21.5° · 48%");
    expect(
      readingsOf(
        "en",
        [
          { temperature: 19.5, humidity: 58 },
          { temperature: 20.2, humidity: 55.4 },
        ],
        "celsius",
      ),
    ).toEqual([
      {
        measure: "temperature",
        text: "19.5\u00a0–\u00a020.2°",
        spoken: "19.5 to 20.2°",
      },
      { measure: "humidity", text: "55\u00a0–\u00a058%", spoken: "55 to 58%" },
    ]);
    expect(readingsText("en", [], "celsius")).toBe("");
  });

  it("leaves out sensors that are offline or have read nothing yet", () => {
    const tiles = tilesOf(
      "en",
      [
        climate("office", "living", 21.5, 48),
        climate("bedroom", "living", null, null),
        climate("hall", "living", 12, 80, "offline"),
      ],
      places,
    );

    expect(sensorReadings(tiles)).toEqual([
      { temperature: 21.5, humidity: 48 },
    ]);
  });
});

describe("light level", () => {
  it("joins a sensor's tile in lux, or is all it says", () => {
    const tiles = tilesOf(
      "en",
      [
        device("office", "Office motion sensor", "living", [
          reading("temperature", 21),
          reading("illuminance", 318),
        ]),
        device("window", "Window sensor", "living", [
          reading("illuminance", 1_064),
        ]),
      ],
      places,
    );

    expect(tiles.map((tile) => tile.status)).toEqual([
      "21° · 320 lx",
      "1,100 lx",
    ]);
  });

  it("ranges across sensors last, and stays out of what Environment ranges", () => {
    const readings = [
      { temperature: 21, humidity: 48, illuminance: 320 },
      { temperature: 19.8, illuminance: 40.4 },
    ];
    expect(readingsOf("en", readings, "celsius").at(-1)).toEqual({
      measure: "illuminance",
      text: "40\u00a0–\u00a0320 lx",
      spoken: "40 to 320 lx",
    });
    expect(readingsText("en", readings, "celsius", climateMeasures)).toBe(
      "19.8\u00a0–\u00a021° · 48%",
    );
  });
});

describe("a motion sensor's tile", () => {
  const now = Date.parse("2026-10-31T12:00:00.000Z");
  const ago = (minutes: number) =>
    new Date(now - minutes * 60_000).toISOString();

  it("is White with Motion now while it sees motion, and says for how long it has seen none", () => {
    const tiles = tilesOf(
      "en",
      [
        device("hall", "Hall motion sensor", "living", [
          motionCapability(true, ago(1)),
        ]),
        device("stairs", "Stairs motion sensor", "living", [
          motionCapability(false, ago(12)),
        ]),
      ],
      places,
      new Map(),
      now,
    );

    expect(
      tiles.map((tile) => [tile.kind, tile.status, tile.look, tile.on]),
    ).toEqual([
      ["motion", "Motion now", "on", true],
      ["motion", "Quiet for 12 min", "off", false],
    ]);
    expect(tiles[1]?.motion).toEqual({ motion: false, changedAt: ago(12) });
  });

  it("says since when on the home's clock, wherever the device is", () => {
    const quiet = (home: Partial<(typeof places)["home"]>) =>
      tilesOf(
        "en",
        [
          device("hall", "Hall motion sensor", "living", [
            // 13:05 in Zurich, 08:05 in New York.
            motionCapability(false, "2026-10-31T12:05:00.000Z"),
          ]),
        ],
        { ...places, home: { ...places.home, ...home } },
        new Map(),
        Date.parse("2026-10-31T14:00:00.000Z"),
      )[0]?.status;
    expect(quiet({ timeZone: "Europe/Zurich" })).toBe("Quiet since 13:05");
    expect(quiet({ timeZone: "America/New_York", hourCycle: "12h" })).toBe(
      "Quiet since 8:05 AM",
    );
  });

  it("waits for its first report, and says when it is offline", () => {
    const tiles = tilesOf(
      "en",
      [
        device("hall", "Hall motion sensor", "living", [
          motionCapability(null),
        ]),
        device(
          "stairs",
          "Stairs motion sensor",
          "living",
          [motionCapability(true, ago(1))],
          "offline",
        ),
      ],
      places,
    );

    expect(tiles.map((tile) => [tile.status, tile.disabled])).toEqual([
      ["Waiting for a reading", false],
      ["Offline", true],
    ]);
    expect(tiles.map((tile) => tile.motion)).toEqual([undefined, undefined]);
  });

  it("says one on a battery gone quiet hasn't been heard from, not how long it has seen no motion", () => {
    const [tile] = tilesOf(
      "en",
      [
        {
          ...device("hall", "Hall motion sensor", "living", [
            motionCapability(false, ago(4 * 24 * 60)),
          ]),
          availability: "unknown",
          lastSeenAt: ago(4 * 24 * 60),
          battery: 6,
        },
      ],
      places,
      new Map(),
      now,
    );

    expect([tile?.status, tile?.motion]).toEqual(["Not heard from", undefined]);
  });

  it("comes before its readings' tile, and on a room's page joins them under Security, which follows Environment", () => {
    const devices = [
      device("office", "Office motion sensor", "living", [
        motionCapability(false, ago(3)),
        reading("temperature", 21),
        reading("illuminance", 320),
      ]),
      remote("button", "Living room button", "living"),
      climate("air", "living", 21.5, 48),
    ];
    const tiles = tilesOf("en", devices, places, new Map(), now);

    expect(tiles.map((tile) => tile.key)).toEqual([
      "office/occupancy",
      "office/temperature",
      "button/button",
      "air/temperature",
    ]);
    expect(
      sectionsOfRoom("en", tiles, devices).map((section) => [
        section.title,
        section.tiles.map((tile) => tile.status),
      ]),
    ).toEqual([
      ["Environment", ["21.5° · 48%"]],
      ["Security", ["Quiet for 3 min"]],
      ["Buttons", ["Idle"]],
    ]);
  });
});
