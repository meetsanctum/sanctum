// @vitest-environment jsdom
import {
  AppScope,
  LanguageProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Overview } from "../../src/ui/overview";
import type { Snapshot } from "../../src/model";

it("withholds a stale difference and removes outside weather when none is selected", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.parse("2026-12-12T12:00:00Z");
  vi.setSystemTime(now);
  const flow = { device: "pipes", capability: "one", intervalMinutes: 5 };
  const back = { device: "pipes", capability: "two", intervalMinutes: null };
  const data: Snapshot = {
    today: "2026-12-12",
    revision: 1,
    entries: [],
    canReadWeather: true,
    canReadHistory: true,
    canReadSensors: true,
    settings: {
      source: "oil",
      sourceName: "Boiler",
      distribution: "floor",
      distributionName: "Downstairs",
      flow,
      back,
      outside: "weather",
      tank: false,
      battery: false,
      tankName: "Cellar",
      capacity: 4000,
      reserve: 300,
      lead: 14,
      currency: "CHF",
      batteryName: "Home",
      batteryCapacity: 10,
      charge: null,
    },
    weatherHistory: [],
    weather: { at: new Date(now - 7200000).toISOString(), value: 3.2 },
    sensors: [
      {
        ...flow,
        name: "Hot pipe",
        value: 31,
        at: new Date(now).toISOString(),
        available: true,
      },
      {
        ...back,
        name: "Cool pipe",
        value: 28.6,
        at: new Date(now - 86400000).toISOString(),
        available: true,
      },
    ],
  };
  const el = document.createElement("div"),
    root = createRoot(el);
  const render = async () => {
    await act(async () =>
      root.render(
        <LanguageProvider language="en">
          <TemperatureUnitProvider unit="celsius">
            <AppScope
              client={
                {
                  call: async () => ({
                    times: [],
                    flow: [],
                    back: [],
                    outside: [],
                    disabled: [],
                  }),
                } as unknown as Parameters<typeof AppScope>[0]["client"]
              }
            >
              <Overview data={data} open={() => {}} edit={() => {}} />
            </AppScope>
          </TemperatureUnitProvider>
        </LanguageProvider>,
      ),
    );
    return el.textContent;
  };
  try {
    expect(await render()).toContain("2.4°");
    expect(el.textContent).toContain("Out of date");
    data.settings.outside = "none";
    expect(await render()).not.toContain("Outside temperature");
    expect(el.textContent).not.toContain("Out of date");
    vi.setSystemTime(now + 15 * 60000);
    expect(await render()).not.toContain("2.4°");
    expect(el.textContent).toContain("Out of date");
  } finally {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
