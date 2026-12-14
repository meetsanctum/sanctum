// @vitest-environment jsdom
import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { createLiveFeed, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { placesSettingsWords } from "../src/places-settings-words";
import { floorDetail, floorRemovalWarning } from "../src/settings-floors";
import {
  removalWarning,
  roomDetail,
  RoomsSection,
} from "../src/settings-rooms";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// Settings → Rooms and Floors in German: every entry worded, the lines and
// warnings its helpers write, and the page as it renders.

const ground = { id: "ground", name: "Erdgeschoss", level: 0 };
const kitchen = { id: "kitchen", name: "Küche", floorId: "ground" };
const office = { id: "office", name: "Büro", floorId: null };
const places: Places = {
  home: {
    name: "Zuhause",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "de",
  },
  floors: [ground],
  rooms: [kitchen, office],
  zones: [],
};

function device(id: string, roomId: string | null) {
  return {
    id,
    name: id,
    driverName: id,
    type: "unknown",
    driver: "sanctum.example",
    manufacturer: null,
    model: null,
    roomId,
    availability: "online",
    lastSeenAt: null,
    firmware: null,
    probe: false,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: "unknown",
    leftAt: null,
    problem: null,
    capabilities: [],
  } satisfies DeviceInfo;
}

describe("Settings → Rooms and Floors' words", () => {
  it("word every entry in German", () => {
    // These labels have the same spelling in German and English.
    expect(
      untranslatedEntries(placesSettingsWords.en, placesSettingsWords.de, [
        "Name",
        "Garage",
        "Neutral",
      ]),
    ).toEqual([]);
  });

  it("write the lines and warnings in German", () => {
    const devices = [device("lamp", "kitchen"), device("plug", "kitchen")];
    expect(roomDetail("de", kitchen, [ground], devices)).toBe(
      "Erdgeschoss · 2 Geräte",
    );
    expect(roomDetail("de", office, [ground], [])).toBe("Keine Geräte");
    expect(floorDetail("de", ground, places)).toBe("Küche");
    expect(floorDetail("de", { ...ground, id: "attic" }, places)).toBe(
      "Noch keine Räume",
    );
    expect(
      removalWarning("de", {
        devices: [
          { id: "lamp", name: "Küchenlicht" },
          { id: "plug", name: "Wasserkocher" },
        ],
        entities: [{ app: "a", type: "mood", title: "Stimmung", count: 4 }],
        workflows: [
          { id: "m", name: "Morgen" },
          { id: "n", name: "Nacht" },
        ],
      }),
    ).toEqual([
      "Seine 2 Geräte kommen zu „Kein Raum“ und bleiben gekoppelt.",
      "4 × Stimmung werden mit entfernt.",
      "Die Workflows „Morgen“ und „Nacht“ verwenden ihn und müssen angepasst werden.",
    ]);
    expect(
      floorRemovalWarning("de", {
        rooms: [
          { id: "hall", name: "Flur" },
          { id: "kitchen", name: "Küche" },
        ],
        workflows: [{ id: "w", name: "Unten aus" }],
      }),
    ).toEqual([
      "Flur und Küche bleiben erhalten, ohne Etage.",
      "Der Workflow „Unten aus“ verwendet sie und muss angepasst werden.",
    ]);
  });
});

describe("Settings → Rooms and Floors in German", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path) => {
      if (path === "/api/places") return places;
      if (path === "/api/devices") return [device("lamp", "kitchen")];
      return {};
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("shows its floors and rooms in German, marked as German", async () => {
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <RoomsSection live={createLiveFeed()} />
        </LanguageProvider>,
      ),
    );
    const headings = [...container.querySelectorAll("h2")].map(
      (heading) => heading.textContent,
    );
    expect(headings).toEqual(["Etagen", "Räume"]);
    const text = container.textContent ?? "";
    expect(text).toContain("Etage hinzufügen");
    expect(text).toContain("Raum hinzufügen");
    expect(text).toContain("Erdgeschoss · 1 Gerät");
    expect(text).toContain("Keine Geräte");
    expect(
      container.querySelector('[aria-label="Mehr zu Küche"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[aria-label="Erdgeschoss verschieben"]'),
    ).not.toBeNull();
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe("de");
  });
});
