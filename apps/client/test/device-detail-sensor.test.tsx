// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { climateSensor, places } from "./device-detail-fixtures";
import {
  button,
  click,
  view,
  dialog,
  historyAnswer,
  live,
  show,
} from "./device-detail-tile-support";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));

describe("a sensor's detail", () => {
  it("keeps the age of its last report current while open", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      vi.setSystemTime(new Date("2026-10-31T12:00:00Z"));
      view.devices = [climateSensor(87)];
      await show();
      await click(button("Office sensor, Temperature 21.5°, Humidity 48%"));
      expect(dialog()?.textContent).toContain("Updated 3 minutes ago");

      await act(async () => vi.advanceTimersByTime(2 * 60_000));

      expect(dialog()?.textContent).toContain("Updated 5 minutes ago");
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes the first partial five-minute period in its day request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-31T12:02:00Z"));
      view.devices = [climateSensor(87)];
      await show();
      await click(button("Office sensor, Temperature 21.5°, Humidity 48%"));
      const queries = vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path.includes("period=5m"))
        .map(([path]) => new URL(path, "http://core").searchParams);
      expect(queries).toHaveLength(2);
      expect(queries.map((query) => query.get("from"))).toEqual([
        "2026-10-30T12:00:00.000Z",
        "2026-10-30T12:00:00.000Z",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Not known when its chart cursor is in a missing period", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-31T12:00:00Z"));
      view.devices = [climateSensor(87)];
      const original = vi.mocked(coreJson).getMockImplementation()!;
      vi.mocked(coreJson).mockImplementation(async (path, init) => {
        if (path.includes("period=5m")) {
          return {
            ...historyAnswer(path),
            fields: {
              value: [
                {
                  start: "2026-10-31T11:45:00.000Z",
                  mean: 20,
                  min: 20,
                  max: 20,
                  seconds: 300,
                },
              ],
            },
          };
        }
        return original(path, init);
      });
      await show();
      await click(button("Office sensor, Temperature 21.5°, Humidity 48%"));
      const chart = dialog()!.querySelector<HTMLElement>(
        '[aria-label="Temperature over the last 24 hours"]',
      )!;
      await act(async () => {
        chart.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
        );
      });
      // 11:52:30 is the missing 11:50–11:55 period, not the 11:45 mean.
      expect(chart.textContent).toContain("Not known");
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens from anywhere on its tile with what it reads, when it last said so, and its battery", async () => {
    view.devices = [climateSensor(87)];
    await show();

    await click(button("Office sensor, Temperature 21.5°, Humidity 48%"));

    expect(dialog()?.querySelector("h2")?.textContent).toBe("Office sensor");
    expect(dialog()?.textContent).toContain("Office · Updated 3 minutes ago");
    // Its readings first, then its Activity and Settings.
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Readings", "Activity", "Settings"]);
    // Each reading's section on Readings, each with its week inside.
    const page = dialog()!.querySelector('[role="tabpanel"][id$="-readings"]')!;
    const readings = [...page.querySelectorAll("section h3")]
      .filter((each) => each.textContent !== "Last 7 days")
      .map((each) => each.parentElement!);
    expect(
      readings.map((each) => each.querySelector("h3")?.textContent),
    ).toEqual(["Temperature", "Humidity"]);
    expect(readings[0]?.textContent).toContain("21.5°");
    expect(readings[1]?.textContent).toContain("48%");
    expect(dialog()?.textContent).toContain("Battery 87%");
    // Its day from the 5-minute roll-ups and its week from the hourly ones,
    // for each reading.
    const asked = vi
      .mocked(coreJson)
      .mock.calls.map(([path]) => path)
      .filter((path) => path.startsWith("/api/history/statistics"));
    expect(asked).toHaveLength(4);
    expect(asked.filter((path) => path.includes("period=5m"))).toHaveLength(2);
    expect(asked.some((path) => path.includes("capability=humidity"))).toBe(
      true,
    );
  });

  it("says a low battery in red with a sign, and shows the home's unit", async () => {
    view.devices = [climateSensor(8)];
    await show();
    await act(async () =>
      live.publish({
        type: "places",
        places: {
          ...places,
          home: { ...places.home, temperatureUnit: "fahrenheit" },
        },
      }),
    );

    await click(button("Office sensor, Temperature 70.7°, Humidity 48%"));

    expect(dialog()?.textContent).toContain("Battery low, 8%: replace it soon");
    expect(dialog()?.textContent).toContain("70.7°");
  });
});
