// @vitest-environment jsdom
import { AppScope, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ui from "../../src/ui/index";
import type { Entry, Snapshot } from "../../src/model";

it.each(["reading", "delivery"] as const)(
  "saves a %s from the main page with its current revision and reloads the tank",
  async (kind) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const initial: Snapshot = {
      today: "2026-12-12",
      revision: 7,
      entries: [
        {
          kind: "reading",
          date: "2026-12-11",
          level: { unit: "litres", value: 1000 },
          resolution: 1,
          unitCost: 1,
          correction: false,
        },
      ],
      settings: {
        source: "oil",
        sourceName: "Boiler",
        distribution: null,
        distributionName: "Heating",
        outside: "none",
        flow: null,
        back: null,
        storage: "tank",
        tankName: "Cellar",
        capacity: 4000,
        reserve: 300,
        lead: 14,
        currency: "CHF",
        batteryName: "Home",
        batteryCapacity: 10,
        charge: null,
      },
      canReadWeather: false,
      canReadHistory: false,
      canReadSensors: false,
      weather: null,
      weatherHistory: [],
      sensors: [],
    };
    const entry: Entry =
      kind === "delivery"
        ? { kind, date: initial.today, litres: 1000, invoiceCents: 123045 }
        : {
            kind,
            date: initial.today,
            level: { unit: "litres", value: 900 },
            resolution: 0.1,
            unitCost: null,
            correction: false,
          };
    const call = vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        ...initial,
        revision: 8,
        entries: [...initial.entries, entry],
      });
    const client = {
      call,
      subscribe: vi.fn(() => () => {}),
    } as unknown as Parameters<typeof AppScope>[0]["client"];
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    const Main = ui.pages.main!;
    const press = async (text: string) => {
      const button = [...el.querySelectorAll("button")].find(
        (b) => b.textContent === text,
      );
      expect(button).toBeDefined();
      await act(async () => button!.click());
    };
    const enter = async (label: string, value: string) => {
      const input = [...el.querySelectorAll("label")]
        .find((row) => row.textContent?.startsWith(label))!
        .querySelector("input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    try {
      await act(async () =>
        root.render(
          <LanguageProvider language="en">
            <AppScope client={client}>
              <Main
                params={{}}
                open={() => {}}
                back={() => {}}
                openSettings={() => {}}
                openDevice={() => {}}
                openHousehold={() => {}}
                openAiModels={() => {}}
                addDevices={() => {}}
              />
            </AppScope>
          </LanguageProvider>,
        ),
      );
      expect(
        el.querySelector('[role="meter"]')?.getAttribute("aria-valuenow"),
      ).toBe("1000");
      await press(kind === "delivery" ? "Add delivery" : "Tank reading");
      await enter(
        kind === "delivery" ? "Litres delivered" : "Oil in the tank",
        kind === "delivery" ? "1000" : "900",
      );
      if (kind === "delivery") await enter("Invoice total", "1230.45");
      await press("Save");
      expect(call).toHaveBeenNthCalledWith(2, "energy.update", {
        revision: 7,
        change: { type: "record", entry },
      });
      expect(call).toHaveBeenNthCalledWith(3, "energy.overview", {
        weatherHistory: false,
      });
      expect(call).toHaveBeenCalledTimes(3);
      expect(el.querySelector("form")).toBeNull();
      expect(
        el.querySelector('[role="meter"]')?.getAttribute("aria-valuenow"),
      ).toBe(kind === "delivery" ? "2000" : "900");
    } finally {
      act(() => root.unmount());
      el.remove();
      vi.unstubAllGlobals();
    }
  },
);
