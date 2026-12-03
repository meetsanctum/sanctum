// @vitest-environment jsdom
import type { EntityInfo, SunTimes } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  container,
  entity,
  fakeClient,
  section,
  show,
  shown,
  sun,
  texts,
  time,
} from "./page-support";

describe("Weather's page in German", () => {
  const german = (entities: EntityInfo[]) =>
    show(fakeClient(entities).client, "celsius", "24h", "Europe/Zurich", "de");

  it("says where to set the location before the home has one", async () => {
    const text = await german([]);

    expect(text).toBe(
      "WetterWetter startet, sobald du den Standort deines Zuhauses in den Einstellungen festgelegt hast.",
    );
    expect(container.querySelector("p")?.getAttribute("lang")).toBe("de");
  });

  it("words the weather now, the hours, the days and today's measures", async () => {
    const text = await german(shown);

    expect(texts(container, "h1")).toEqual(["Wetter"]);
    expect(texts(container, "h2")).toEqual([
      "Jetzt",
      "Nächste 24 Stunden",
      "Nächste 10 Tage",
      "Heute",
      "Sonne",
    ]);
    expect(texts(section("Jetzt"), "p")).toEqual([
      "11°",
      "Regen",
      "Gefühlt 10° · Höchstwert 14° · Tiefstwert 6°",
      `Regen bis ${time(16)}, danach trocken.`,
    ]);
    const columns = [
      ...(section("Nächste 24 Stunden")?.querySelectorAll("ol > li") ?? []),
    ];
    expect(columns[0]?.textContent).toBe(
      "Jetzt11°80\u00a0% Wahrscheinlichkeit für Regen oder Schnee",
    );
    // Midnight in Zurich starts Friday, as German writes it.
    expect(columns[7]?.querySelector("span")?.textContent).toBe("Fr");
    expect(
      section("Nächste 24 Stunden")
        ?.querySelector("svg:has(polyline)")
        ?.getAttribute("aria-label"),
    ).toBe("Temperaturen in diesen Stunden, von 4° bis 12°");
    const days = section("Nächste 10 Tage");
    expect(texts(days, "ul > li")[0]).toBe(
      "Heute80\u00a0% Wahrscheinlichkeit für Regen oder SchneeTiefstwert 6°Höchstwert 14°",
    );
    expect(
      [...(days?.querySelectorAll("ul > li svg") ?? [])].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Regen", "Teilweise bewölkt", "Klar", "Leichter Regen"]);
    const today = section("Heute");
    expect(texts(today, "h3")).toEqual([
      "Regen",
      "Wind",
      "UV-Index",
      "Luftfeuchtigkeit",
    ]);
    expect(
      [...(today?.querySelectorAll("h3") ?? [])].map((each) =>
        texts(each.parentElement, "p"),
      ),
    ).toEqual([
      ["6,5mm", `Bis ${time(16)}`],
      ["14km/h", "W, Böen 22"],
      ["1", "Den ganzen Tag niedrig"],
      ["74\u00a0%", "Taupunkt 7°"],
    ]);
    const sun = section("Sonne");
    expect(sun?.textContent).toBe(
      `Sonne10 Std. 11 Min. TageslichtSonnenaufgang ${time(7, "05")}Sonnenuntergang ${time(17, "16")}`,
    );
    expect(
      sun?.querySelector('svg[role="img"]')?.getAttribute("aria-label"),
    ).toBe(
      "Die Sonne ist aufgegangen und hat 29\u00a0% ihres Wegs bis zum Sonnenuntergang zurückgelegt",
    );
    expect(text).toMatch(
      new RegExp(
        `Aktualisiert um ${time(9, "58")} · Vorhersage von Open-Meteo$`,
      ),
    );
    expect(text).not.toMatch(/[A-Z][a-z]+ (the|of|until|rain)\b/);
  });

  it("says when the sun neither rises nor sets, and that no forecast has come", async () => {
    const polarSun: SunTimes = {
      ...sun,
      days: sun.days.map((day) => ({ ...day, sunrise: null, sunset: null })),
    };
    const text = await german([entity("sun", "sun", polarSun)]);

    expect(text).toContain("Noch keine Vorhersage.");
    expect(section("Sonne")?.textContent).toBe(
      "SonneDie Sonne geht heute weder auf noch unter.",
    );
  });
});
