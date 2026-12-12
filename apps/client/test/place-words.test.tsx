// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { createLiveFeed, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { tilesOf } from "../src/device-tiles";
import { CategoryPage, RoomPage } from "../src/place-pages";
import { placeWords } from "../src/place-words";
import { readingsOf } from "../src/readings";
import { useSectionEntities } from "../src/room-sections";
import { tileWords } from "../src/tile-words";
import { useDevices } from "../src/use-devices";
import {
  contactSensor,
  lamp,
  loose,
  motionSensor,
  places,
  plug,
  sensor,
} from "./place-pages-fixtures";

// Opens a room's line as a list from its page's top bar.
const openStatus = vi.fn();

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// Room and category pages in German: every entry of their words and the
// tiles' worded, what the tiles and readings say, and the pages as they
// render.

describe("the places' and tiles' words", () => {
  it("word every entry in German", () => {
    expect(
      untranslatedEntries(placeWords.en, placeWords.de, [
        // Counts, names and readings joined as English joins them.
        "7 offline",
        "7, 8",
        "7, 8. 9",
        "7 in 8",
        "7 in 8: 9",
        "7: 8",
      ]),
    ).toEqual([]);
    expect(
      untranslatedEntries(tileWords.en, tileWords.de, ["Offline"]),
    ).toEqual([]);
  });

  it("say what the tiles and readings show in German", () => {
    const tiles = tilesOf("de", [lamp, plug, loose], places);
    expect(tiles.map((tile) => tile.status)).toEqual([
      "40\u00a0%",
      "Ein",
      "Aus",
    ]);
    expect(
      readingsOf(
        "de",
        [
          { temperature: 21.5, humidity: 45, illuminance: 1064 },
          { humidity: 52 },
        ],
        "celsius",
      ),
    ).toEqual([
      { measure: "temperature", text: "21,5°", spoken: "21,5°" },
      {
        measure: "humidity",
        text: "45\u00a0–\u00a052 %",
        spoken: "45 bis 52 %",
      },
      { measure: "illuminance", text: "1.100 lx", spoken: "1.100 lx" },
    ]);
  });

  it("shows motion and contact statuses in the screen's language", () => {
    const tiles = tilesOf(
      "de",
      [
        motionSensor("motion", "office", { motion: true, minutesAgo: 0 }),
        contactSensor("door", "Door", "office", false),
      ],
      places,
    );
    expect(tiles.map((tile) => tile.status)).toEqual([
      "Bewegung erkannt",
      "Geschlossen",
    ]);
  });
});

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let devices: DeviceInfo[];

function Pages(props: { page: "room" | "lights" }) {
  const shown = useDevices(live);
  const entities = useSectionEntities(live, [], () => undefined);
  return props.page === "room" ? (
    <RoomPage
      openStatus={openStatus}
      roomId="office"
      devices={shown}
      apps={[]}
      entities={entities}
      openDevice={() => undefined}
      openThermostat={() => undefined}
      back={() => undefined}
    />
  ) : (
    <CategoryPage
      live={live}
      id="lights"
      devices={shown}
      openDevice={() => undefined}
      openRoom={() => undefined}
      back={() => undefined}
    />
  );
}

async function show(page: "room" | "lights") {
  await act(async () => {
    root.render(
      <LanguageProvider language="de">
        <Pages page={page} />
      </LanguageProvider>,
    );
  });
  await act(async () => {
    live.refresh();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live = createLiveFeed();
  devices = [lamp, plug, loose, sensor("climate", "office", 21, 48)];
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
    throw new Error(`Unexpected ${path}`);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("room and category pages in German", () => {
  it("show a room's page in German, marked as German", async () => {
    await show("room");
    const page = container.querySelector("[lang]");
    expect(page?.getAttribute("lang")).toBe("de");
    const headings = [...container.querySelectorAll("h2")].map(
      (heading) => heading.textContent,
    );
    expect(headings).toContain("Licht");
    expect(
      container.querySelector('[data-slot="room-status"]')?.textContent,
    ).toBe("Temperatur 21°");
    expect(
      container.querySelector('button[aria-label^="Licht in Office,"]'),
    ).not.toBeNull();
  });

  it("show Lights' page with its card in German", async () => {
    await show("lights");
    const card = container.querySelector<HTMLElement>(
      '[role=group][aria-label="Licht"]',
    );
    expect(card?.getAttribute("lang")).toBe("de");
    expect(card?.textContent).toContain("1 an");
    expect(
      card?.querySelector('button[aria-label="1 Licht ausschalten"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain("Kein Raum");
  });
});
