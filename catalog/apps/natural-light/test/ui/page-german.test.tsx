// @vitest-environment jsdom
import type { Places } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  container,
  device,
  fakeClient,
  rows,
  show,
  target,
  today,
} from "./page-support";

// Natural Light's page in German: its title, today's curve and where each
// light stands, by room, with numbers as German writes them.

const german = (client: Parameters<typeof show>[0]) =>
  show(client, () => undefined, "24h", "de");

const headings = () =>
  [...container.querySelectorAll("h2")].map((each) => each.textContent);

describe("Natural Light's page in German", () => {
  it("says where to set the location before the home has one", async () => {
    const text = await german(
      fakeClient({ devices: [], entities: [], preview: null }).client,
    );

    expect(text).toContain(
      "Natürliches Licht folgt der Sonne, sobald du den Standort deines Zuhauses in den Einstellungen festgelegt hast.",
    );
    expect(text).toContain(
      "Noch keine Lichter, deren Farbtemperatur sich ändern lässt.",
    );
    expect(headings()).toEqual(["Heute", "Lichter"]);
    expect(container.querySelector("article")?.getAttribute("lang")).toBe("de");
  });

  it("words today's curve and where each light stands", async () => {
    const text = await german(
      fakeClient({
        devices: [
          device("office", "Office light"),
          device("hall", "Hall light"),
          device("desk", "Desk lamp"),
          device("dimmed", "Dimmed lamp"),
        ],
        entities: [
          target("office", "following"),
          target("hall", "paused"),
          target("dimmed", "dimmed"),
        ],
        preview: today,
      }).client,
    );

    expect(
      [...container.querySelectorAll("h1")].map((each) => each.textContent),
    ).toEqual(["Natürliches Licht"]);
    expect(container.querySelector("h1")?.getAttribute("lang")).toBe("de");
    expect(text).toContain("4.150 K");
    expect(text).toContain(
      "Sonnenaufgang 07:04 · Höhepunkt 12:09 · Sonnenuntergang 17:13",
    );
    expect(
      container.querySelector('svg[role="img"]')?.getAttribute("aria-label"),
    ).toBe(
      "Von 2.000 K bei 80 % in der Nacht bis 5.500 K bei 100 % am Höhepunkt",
    );
    expect(rows()).toEqual([
      "Desk lampFolgt nicht",
      "Dimmed lampFolgt · 3.450 K bei deiner HelligkeitFortsetzen",
      "Hall lightPausiert, bis es ausgeschaltet wirdFortsetzen",
      "Office lightFolgt · 3.450 K bei 92 %",
    ]);
    expect(
      container.querySelector(
        '[aria-label="Office light folgt dem natürlichen Licht"]',
      ),
    ).not.toBeNull();
  });

  it("says how many of a room's lights follow, and that it is off", async () => {
    const places: Places = {
      home: {
        name: "Home",
        timeZone: "Europe/Zurich",
        temperatureUnit: "celsius",
        currency: "CHF",
        hourCycle: "24h",
        language: "de",
      },
      floors: [],
      zones: [],
      rooms: [{ id: "office", name: "Office", floorId: null }],
    };
    await german(
      fakeClient({
        devices: [
          device("ceiling", "Ceiling", true, "office"),
          device("desk", "Desk lamp", true, "office"),
          device("loose", "Loose lamp", true, null),
        ],
        entities: [target("ceiling", "off")],
        preview: today,
        places,
        settings: { on: false },
      }).client,
    );

    expect(container.textContent).toContain(
      "Natürliches Licht ist ausLichter bleiben, wie sie sind, und ändern sich nicht mit dem Tag.Einstellungen öffnen",
    );
    expect(headings()).toEqual(["Heute", "Office", "Kein Raum"]);
    expect(container.textContent).toContain("1 von 2 Lichtern folgt");
    expect(container.textContent).toContain("Kein Licht folgt");
    expect(rows()[0]).toBe("CeilingNatürliches Licht ist aus");
    expect(
      container.querySelector(
        '[aria-label="Lichter in Office folgen dem natürlichen Licht"]',
      ),
    ).not.toBeNull();
    expect(
      container.querySelector(
        '[role="switch"][aria-label="Lichter ohne Raum folgen dem natürlichen Licht"]',
      ),
    ).not.toBeNull();
  });
});
