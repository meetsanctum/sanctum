import {
  AppScope,
  CurrencyProvider,
  LanguageProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import ui from "../../src/ui/index";
import { change, type Snapshot } from "../../src/model";
import type { TemperatureHistory } from "../../src/history";

type Client = Parameters<typeof AppScope>[0]["client"];
export const initial = (): Snapshot => ({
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
    tank: true,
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
  canReadWeather: false,
  canReadHistory: false,
  canReadSensors: false,
  weather: null,
  weatherHistory: [],
  sensors: [],
});
let cleanup: () => void;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup?.();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
export function mount(data = initial(), currency: "CHF" | "EUR" = "CHF") {
  const history = vi.fn<() => Promise<TemperatureHistory>>();
  const call = vi.fn(async (action: string, input: unknown) => {
    if (action === "energy.overview") return data;
    if (action === "energy.history") return history();
    if (action !== "energy.update") throw new Error(action);
    if ((input as { revision: number }).revision !== data.revision)
      throw new Error("Energy changed before this save");
    const update = change.parse((input as { change: unknown }).change);
    data = {
      ...data,
      revision: data.revision + 1,
      ...(update.type === "setup"
        ? { settings: update.settings }
        : { entries: [...data.entries, update.entry] }),
    };
    return { revision: data.revision };
  });
  const subscribe = vi.fn<Client["subscribe"]>(() => () => {});
  const client = { call, subscribe } as unknown as Client;
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  cleanup = () => {
    act(() => root.unmount());
    el.remove();
  };
  const Main = ui.pages.main!;
  const press = async (text: string) => {
    const button = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === text || b.getAttribute("aria-label") === text,
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  const field = (label: string) =>
    [...el.querySelectorAll("label")].find((row) =>
      row.textContent?.startsWith(label),
    )!;
  const enter = async (label: string, value: string) => {
    const input =
      el.querySelector<HTMLInputElement>(`input[name="${label}"]`) ??
      field(label).querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const select = async (label: string, value: string) => {
    const input =
      el.querySelector<HTMLSelectElement>(
        `section[aria-labelledby="${label}"] select`,
      ) ??
      [...el.querySelectorAll("select")].find(
        (s) => s.getAttribute("aria-label") === label,
      ) ??
      field(label).querySelector("select")!;
    await act(async () => {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const render = async () => {
    await act(async () =>
      root.render(
        <LanguageProvider language="en">
          <TemperatureUnitProvider unit="celsius">
            <CurrencyProvider currency={currency}>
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
            </CurrencyProvider>
          </TemperatureUnitProvider>
        </LanguageProvider>,
      ),
    );
  };
  return { el, call, history, subscribe, press, enter, select, render };
}
