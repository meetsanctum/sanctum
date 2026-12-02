// @vitest-environment jsdom
import type { LightFeatures, LightState } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DayStripChart, WeekRangeChart, type WeekRange } from "../src/charts";
import { chartWords } from "../src/charts/words";
import { HomeTimeZoneProvider } from "../src/home-clock";
import { LanguageProvider } from "../src/language";
import { LightControls } from "../src/light-controls";
import { lightWords } from "../src/light-words";
import { pressWords } from "../src/press-words";
import {
  buttonLabel,
  pressGroups,
  pressLabel,
  pressTitle,
} from "../src/presses";

// ui-sdk's components and charts on a screen in German: their own words,
// the home's days and dates, and a remote's presses.

// A name of a colour or a state that German writes as English does, and a
// unit after a number.
const sameInBoth = ["Offline", "Orange", "Cyan", "Magenta", "7 K"];

describe("ui-sdk's words in German", () => {
  it("translate every entry", () => {
    expect(untranslatedEntries(chartWords.en, chartWords.de)).toEqual([]);
    expect(
      untranslatedEntries(lightWords.en, lightWords.de, sameInBoth),
    ).toEqual([]);
    expect(untranslatedEntries(pressWords.en, pressWords.de)).toEqual([]);
  });
});

describe("a remote's presses in German", () => {
  it("names presses and buttons in the language asked for", () => {
    expect(pressLabel("double", "de")).toBe("Zweimal drücken");
    expect(pressLabel("hold", "de")).toBe("Gedrückt halten");
    expect(buttonLabel("on", "de")).toBe("Ein-Taste");
    expect(buttonLabel("2", "de")).toBe("Taste 2");
    const actions = ["on_press", "on_hold", "off_press"];
    const groups = pressGroups(actions, "de");
    expect(groups.map(({ button }) => button)).toEqual([
      "Ein-Taste",
      "Aus-Taste",
    ]);
    expect(pressTitle("on_hold", groups, "de")).toBe(
      "Ein-Taste, gedrückt halten",
    );
  });

  it("stays English when no language is given", () => {
    expect(pressLabel("double")).toBe("Double press");
    expect(buttonLabel("on")).toBe("On button");
  });
});

describe("the home's clock in German", () => {
  const zurich = homeClock({ timeZone: "Europe/Zurich" });
  const wednesday = Date.parse("2026-11-25T12:00:00+01:00");

  it("writes days in the clock's language and times as before", () => {
    const german = zurich.inLanguage("de");
    expect(german.language).toBe("de");
    expect(german.weekdayText(wednesday)).toBe("Mi");
    expect(german.longWeekdayText(wednesday)).toBe("Mittwoch");
    expect(german.timeText(wednesday)).toBe(zurich.timeText(wednesday));
    expect(zurich.weekdayText(wednesday)).toBe("Wed");
  });
});

describe("components on a German screen", () => {
  const hour = 60 * 60_000;
  const now = Date.parse("2026-11-18T15:30:00+01:00");
  const zurich = homeClock({ timeZone: "Europe/Zurich" });
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(520);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const render = async (element: ReactElement) => {
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <HomeTimeZoneProvider timeZone="Europe/Zurich">
            {element}
          </HomeTimeZoneProvider>
        </LanguageProvider>,
      ),
    );
    await act(async () => vi.advanceTimersByTime(20));
  };
  const group = () => container.querySelector<HTMLElement>('[role="group"]')!;
  const listed = () =>
    [...container.querySelectorAll("ul.sr-only > li")].map(
      (item) => item.textContent,
    );
  const labels = () =>
    [...container.querySelectorAll("[aria-label]")].map((each) =>
      each.getAttribute("aria-label"),
    );

  it("label a light's controls in German", async () => {
    const features: LightFeatures = {
      brightness: true,
      colorTemperature: { min: 153, max: 500 },
      color: true,
    };
    const state: LightState = {
      on: true,
      brightness: 60,
      colorMode: "color",
      hue: 28,
      saturation: 65,
      colorTemperature: 370,
    };
    await render(
      <LightControls
        name="Lampe"
        features={features}
        state={state}
        onCommand={() => {}}
      />,
    );
    expect(labels()).toEqual(
      expect.arrayContaining(["Helligkeit von Lampe", "Ausschalten"]),
    );
    expect(container.textContent).toContain("Farbe");
    expect(container.textContent).toContain("Weiß");
  });

  it("say a chart's days, gaps and states in German", async () => {
    const days = [6, 5, 4, 3, 2, 1, 0].map((back, index): WeekRange => {
      const start = zurich.startOfDay(now, back);
      return index === 2
        ? { start, min: null, max: null }
        : { start, min: 18, max: 21 };
    });
    await render(
      <WeekRangeChart
        days={days}
        now={now}
        format={{
          gutter: 36,
          shown: (value: number) => value,
          grid: (value: number) => `${value}°`,
          range: (min: number, max: number) => `${min}–${max}°`,
        }}
        name="Temperatur"
      />,
    );
    expect(group().getAttribute("aria-label")).toBe(
      "Temperatur, Tiefst- und Höchstwert pro Tag",
    );
    expect(listed()[2]).toBe("Sa., 14. Nov.: Unbekannt");
    expect(listed()[6]).toBe("Mi., 18. Nov.: 18–21°");
    expect(container.textContent).toContain("Heute");

    const from = now - 24 * hour;
    await render(
      <DayStripChart
        spans={[
          { from, to: now - 2 * hour, mark: "off" },
          {
            from: now - 2 * hour,
            to: now,
            mark: { level: 100, colour: "#fff" },
          },
        ]}
        from={from}
        to={now}
        levels
      />,
    );
    expect(group().getAttribute("aria-label")).toBe(
      "Helligkeit in den letzten 24 Stunden",
    );
    expect(listed().at(-1)).toBe("13:30 bis 15:30: 100\u00a0%");
  });
});
