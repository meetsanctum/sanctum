import { deviceCategories, type ThermostatState } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { describe, expect, it } from "vitest";

import {
  onePerDeviceIn,
  oneTilePerDevice,
  sectionsByRoom,
  tilesIn,
} from "../src/device-tile-sections";
import { tilesOf } from "../src/device-tiles";
import {
  roomLineThermostat,
  someCool,
  thermostatsText,
} from "../src/thermostat";
import { thermostatWords } from "../src/thermostat-words";
import {
  climate,
  device,
  motionCapability,
  places,
  plug,
  reading,
  thermostat,
  thermostatCapability,
} from "./device-tiles-fixtures";

// What thermostats say (thermostat.ts): on their tiles, behind their
// room's temperature in its line, on Environment's card and in the home's status, in
// English and German.

const heating: ThermostatState = {
  mode: "heat",
  temperature: 17.5,
  heatTarget: 21,
  coolTarget: null,
  action: "heating",
};
const holding: ThermostatState = {
  mode: "heat",
  temperature: 19.2,
  heatTarget: 20,
  coolTarget: null,
  action: "idle",
};
const off: ThermostatState = {
  mode: "off",
  temperature: 17.5,
  heatTarget: 18,
  coolTarget: null,
  action: "idle",
};

const tileOf = (
  state: ThermostatState | null,
  availability: "online" | "offline" = "online",
  language: "en" | "de" = "en",
) =>
  tilesOf(
    language,
    [thermostat("t", "Office Thermostat", "living", state, availability)],
    places,
  )[0]!;

describe("a thermostat's tile", () => {
  it("says the temperature it goes by, then what it is doing", () => {
    expect(tileOf(heating)).toMatchObject({
      kind: "thermostat",
      status: "17.5° · Heating to 21°",
      action: "heating",
    });
    expect(tileOf(holding).status).toBe("19.2° · Set to 20°");
    expect(tileOf(holding).action).toBeUndefined();
    expect(tileOf(off).status).toBe("17.5° · Off");
  });

  it("shows the temperature it goes by and its name, saying what it is doing to screen readers alone", () => {
    for (const state of [heating, holding, off]) {
      expect(tileOf(state)).toMatchObject({
        temperature: `${state.temperature}°`,
        statusSpokenOnly: true,
      });
    }
    expect(tileOf(heating, "online", "de").temperature).toBe("17,5°");
  });

  it("shows its temperature beside a line saying it missed the last command", () => {
    const missed = tilesOf(
      "en",
      [
        device("t", "Office Thermostat", "living", [
          { ...thermostatCapability(heating), sync: "conflict" },
        ]),
      ],
      places,
    )[0]!;
    expect(missed).toMatchObject({
      temperature: "17.5°",
      status: "Not responding",
    });
    expect(missed.statusSpokenOnly).toBeUndefined();
  });

  it("says only what it is doing where it measures nothing, and shows it", () => {
    const blind = tileOf({ ...holding, temperature: null });
    expect(blind.status).toBe("Set to 20°");
    expect(blind.temperature).toBeUndefined();
    expect(blind.statusSpokenOnly).toBeUndefined();
  });

  it("says a sensor error where the temperature it goes by is one it can't have", () => {
    const wrong = (language: "en" | "de") =>
      tilesOf(
        language,
        [
          device("t", "Office Thermostat", "living", [
            {
              ...thermostatCapability({ ...off, temperature: null }),
              readingError: true,
            },
          ]),
        ],
        places,
      )[0]!.status;
    expect(wrong("en")).toBe("Sensor error · Off");
    expect(wrong("de")).toBe("Sensorfehler · Aus");
  });

  it("says it is offline, and switches nothing", () => {
    expect(tileOf(heating, "offline")).toMatchObject({
      status: "Offline",
      disabled: true,
      on: false,
    });
    expect(tileOf(heating, "offline").action).toBeUndefined();
    expect(tileOf(heating, "offline").temperature).toBeUndefined();
  });

  it("says it in German", () => {
    expect(tileOf(heating, "online", "de").status).toBe(
      "17,5° · Heizt auf 21°",
    );
    expect(tileOf(holding, "online", "de").status).toBe(
      "19,2° · Auf 20° gestellt",
    );
  });

  it("comes before a room's sensors under Environment", () => {
    const tiles = tilesOf(
      "en",
      [
        climate("a", "living", 19, 50),
        thermostat("z", "Zone Thermostat", "living", holding),
      ],
      places,
    );
    const [section] = sectionsByRoom("en", tiles, places);
    expect(section!.tiles.map((tile) => tile.name)).toEqual([
      "Zone Thermostat",
      "a sensor",
    ]);
  });
  it("keeps the thermostat's flame and its relay on separate tiles", () => {
    const devices = [
      device("t", "Thermostat", "living", [
        plug("relay", false),
        thermostatCapability(heating),
      ]),
    ];
    const tiles = tilesOf("en", devices, places);
    expect(oneTilePerDevice(tiles, devices)).toMatchObject([
      {
        category: "environment",
        tile: {
          kind: "thermostat",
          capabilityId: "thermostat",
          action: "heating",
          status: "17.5° · Heating to 21°",
        },
      },
      {
        category: "switches",
        tile: { kind: "switch", capabilityId: "relay", status: "Off" },
      },
    ]);
  });
});

describe("Environment's page", () => {
  const environment = deviceCategories.find(
    (category) => category.id === "environment",
  )!;
  const shown = (devices: Parameters<typeof tilesOf>[1]) =>
    onePerDeviceIn(
      tilesIn(environment, tilesOf("en", devices, places)),
      devices,
    ).map((tile) => `${tile.name}: ${tile.kind}`);

  it("shows a thermostat that measures by its thermostat's tile alone", () => {
    expect(
      shown([
        device("t", "Hall Display", "living", [
          thermostatCapability(holding),
          reading("temperature", 19.2),
          reading("humidity", 48),
        ]),
        climate("c", "living", 19, 50),
      ]),
    ).toEqual(["Hall Display: thermostat", "c sensor: sensor"]);
  });

  it("keeps the readings of a motion sensor, whose own tile is under Security", () => {
    expect(
      shown([
        device("m", "Hall Motion", "living", [
          motionCapability(false),
          reading("illuminance", 40),
        ]),
      ]),
    ).toEqual(["Hall Motion: sensor"]);
  });
});

describe("a room's line", () => {
  const tiles = (language: "en" | "de" = "en") =>
    tilesOf(
      language,
      [
        thermostat("b", "Radiator", "living", heating),
        thermostat("a", "Floor Heating", "living", off),
        thermostat("c", "Attic Valve", "living", holding, "offline"),
      ],
      places,
    );

  it("opens its first thermostat by name that heats, else its first by name", () => {
    expect(roomLineThermostat("en", tiles())).toMatchObject({
      action: "heating",
      doing: "Heating to 21°",
      current: "17.5°",
    });
    expect(roomLineThermostat("en", tiles())?.tile.name).toBe("Radiator");
    expect(
      roomLineThermostat(
        "en",
        tiles().filter((tile) => tile.name !== "Radiator"),
      ),
    ).toMatchObject({ action: null, doing: "Off" });
  });

  it("has none where no thermostat answers", () => {
    expect(
      roomLineThermostat(
        "en",
        tiles().filter((tile) => tile.name === "Attic Valve"),
      ),
    ).toBeNull();
  });

  it("says it in German", () => {
    expect(roomLineThermostat("de", tiles("de"))).toMatchObject({
      doing: "Heizt auf 21°",
      current: "17,5°",
    });
  });
});

describe("thermostats together", () => {
  const states = [heating, heating, off, holding];
  const tiles = (language: "en" | "de" = "en") =>
    tilesOf(
      language,
      states.map((state, index) =>
        thermostat(`t${index}`, `Thermostat ${index}`, "living", state),
      ),
      places,
    );

  it("say how many heat and how many are off", () => {
    expect(thermostatsText("en", tiles())).toBe("2 heating · 1 off");
    expect(thermostatsText("de", tiles("de"))).toBe("2 heizen · 1 aus");
  });

  it("say how many cool beside them", () => {
    const cooling = tileOf({
      ...holding,
      mode: "cool",
      coolTarget: 24,
      action: "cooling",
    });
    expect(thermostatsText("en", [...tiles(), cooling, cooling])).toBe(
      "2 heating · 2 cooling · 1 off",
    );
    expect(thermostatsText("de", [cooling])).toBe("1 kühlt");
  });

  it("say none heats while all hold their targets", () => {
    const holdingOnly = tiles().filter(
      (tile) => tile.thermostat?.doing === "idle",
    );
    expect(thermostatsText("en", holdingOnly)).toBe("Not heating");
  });

  it("say they are idle, not that they don't heat, where one can cool", () => {
    const pump = (state: ThermostatState) =>
      tilesOf(
        "en",
        [
          device("p", "Bedroom Heat Pump", "bedroom", [
            thermostatCapability(state, ["off", "heat", "cool", "auto"]),
          ]),
        ],
        places,
      )[0]!;
    const cooler = pump({
      ...holding,
      mode: "cool",
      coolTarget: 24,
    });
    const heater = tileOf(holding);
    expect(someCool([heater])).toBe(false);
    expect(someCool([heater, cooler])).toBe(true);
    expect(thermostatsText("en", [heater, cooler])).toBe("Idle");
    expect(thermostatsText("de", [cooler])).toBe("Im Leerlauf");
    expect(
      thermostatsText("en", [cooler, pump({ ...holding, action: null })]),
    ).toBe("Status unknown");
  });

  it("says when heating activity is unknown", () => {
    expect(
      thermostatsText("en", [
        tileOf(holding),
        tileOf({ ...holding, action: null }),
      ]),
    ).toBe("Heating status unknown");
  });

  it("say nothing without any", () => {
    expect(thermostatsText("en", [])).toBeNull();
  });
});

describe("thermostats in German", () => {
  it("word every entry", () => {
    // Offline and Auto are the same words in German.
    expect(
      untranslatedEntries(thermostatWords.en, thermostatWords.de, [
        "Offline",
        "Auto",
        "7 · 8",
        "7, 8",
        "7, 8, 9",
        "7",
      ]),
    ).toEqual([]);
  });
});

it("keeps cooling in tiles and room text in both languages", () => {
  const state: ThermostatState = {
    ...heating,
    mode: "cool",
    action: "cooling",
    heatTarget: null,
    coolTarget: 24,
  };
  for (const [language, doing] of [
    ["en", "Cooling to 24°"],
    ["de", "Kühlt auf 24°"],
  ] as const) {
    const tile = tileOf(state, "online", language);
    expect(tile.status).toBe(`17${language === "de" ? "," : "."}5° · ${doing}`);
    expect(roomLineThermostat(language, [tile])?.doing).toBe(doing);
  }
});

it("says the range it keeps in auto, and what it does while it heats or cools", () => {
  const auto: ThermostatState = {
    ...heating,
    temperature: 22,
    mode: "auto",
    action: "idle",
    heatTarget: 20,
    coolTarget: 24,
  };
  for (const [language, keeping, cooling] of [
    ["en", "Keeping 20 – 24°", "Cooling to 24°"],
    ["de", "Hält 20 – 24°", "Kühlt auf 24°"],
  ] as const) {
    const tile = tileOf(auto, "online", language);
    expect(tile.status).toContain(keeping);
    expect(roomLineThermostat(language, [tile])).toMatchObject({
      action: null,
      doing: keeping,
    });
    const cools = tileOf(
      { ...auto, temperature: 25, action: "cooling" },
      "online",
      language,
    );
    expect(cools.action).toBe("cooling");
    expect(roomLineThermostat(language, [cools])).toMatchObject({
      action: "cooling",
      doing: cooling,
    });
  }
});
