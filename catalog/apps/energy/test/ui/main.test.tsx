// @vitest-environment jsdom
import {
  AppScope,
  LanguageProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ui from "../../src/ui/index";
import { change, type Entry, type Snapshot } from "../../src/model";
import type { TemperatureHistory } from "../../src/history";

type Client = Parameters<typeof AppScope>[0]["client"];
const initial = (): Snapshot => ({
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
function mount(data = initial()) {
  const history = vi.fn<() => Promise<TemperatureHistory>>();
  const call = vi.fn(async (action: string, input: unknown) => {
    if (action === "energy.overview") return data;
    if (action === "energy.history") return history();
    if (action !== "energy.update") throw new Error(action);
    const update = change.parse((input as { change: unknown }).change);
    data = {
      ...data,
      revision: data.revision + 1,
      ...(update.type === "setup"
        ? { settings: update.settings }
        : { entries: [...data.entries, update.entry] }),
    };
    return {};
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
    const button = [...el.querySelectorAll("button")].find(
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
    const input = field(label).querySelector("input")!;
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
          </TemperatureUnitProvider>
        </LanguageProvider>,
      ),
    );
  };
  return { el, call, history, subscribe, press, enter, select, render };
}

it.each(["reading", "delivery"] as const)(
  "saves a %s from the main page with its current revision and reloads the tank",
  async (kind) => {
    const { el, call, press, enter, render } = mount();
    const entry: Entry =
      kind === "delivery"
        ? { kind, date: "2026-12-12", litres: 1000, invoiceCents: 123045 }
        : {
            kind,
            date: "2026-12-12",
            level: { unit: "litres", value: 900 },
            resolution: 0.1,
            unitCost: null,
            correction: false,
          };
    await render();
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
  },
);

it("configures heating and sensor bindings through Settings and reloads the overview", async () => {
  const data = initial();
  data.settings = { ...data.settings, source: null, storage: null };
  data.entries = [];
  data.canReadSensors = true;
  const flow = { device: "pipes", capability: "one", intervalMinutes: null };
  const back = { ...flow, capability: "two" };
  data.sensors = [flow, back].map((part, i) => ({
    ...part,
    name: i ? "Cool pipe" : "Hot pipe",
    value: i ? 28 : 31,
    at: null,
    available: true,
  }));
  const { el, call, press, enter, select, render } = mount(data);
  await render();
  await press("Settings");
  await select("Heat Source", "pump");
  await enter("Name", "Utility pump");
  await select("Heat Distribution", "floor");
  await enter("Name", "Downstairs");
  await select("Flow", JSON.stringify([flow.device, flow.capability]));
  await select("Return", JSON.stringify([back.device, back.capability]));
  await select("distribution", "radiators");
  await select("Outside temperature", "weather");
  await press("Save");
  expect(call).toHaveBeenNthCalledWith(2, "energy.update", {
    revision: 7,
    change: {
      type: "setup",
      settings: {
        ...data.settings,
        source: "pump",
        sourceName: "Utility pump",
        distribution: "radiators",
        distributionName: "Downstairs",
        flow,
        back,
        outside: "weather",
      },
    },
  });
  expect(call).toHaveBeenNthCalledWith(3, "energy.overview", {
    weatherHistory: false,
  });
  expect(el.querySelector("form")).toBeNull();
  expect(el.textContent).toContain("Downstairs");
  expect(el.textContent).toContain("Hot pipe");
  expect(el.textContent).toContain("Cool pipe");
  expect(el.textContent).toContain("3°");
});

it.each(["battery", "none"] as const)(
  "discards invalid equipment drafts when storage changes to %s",
  async (storage) => {
    const data = initial();
    data.settings.distribution = "floor";
    const { el, call, press, enter, select, render } = mount(data);
    await render();
    await press("Settings");
    await press("Edit Boiler");
    await enter("Name", "");
    await select("source", "");
    await press("Edit Heating");
    await enter("Name", "");
    await select("distribution", "");
    await press("Edit Cellar");
    await enter("Reserve (L)", "4000");
    await press("Save");
    expect(call).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      "The reserve must be below capacity.",
    );
    await enter("Name", "");
    await select("storage", storage === "none" ? "" : storage);
    await press("Save");
    expect(call).toHaveBeenNthCalledWith(2, "energy.update", {
      revision: 7,
      change: {
        type: "setup",
        settings: {
          ...data.settings,
          source: null,
          distribution: null,
          storage: storage === "none" ? null : storage,
        },
      },
    });
    expect(el.querySelector("form")).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    // Selecting the saved tank again retains its settings and recorded oil.
    await press("Settings");
    await select("storage", "tank");
    await press("Save");
    expect(
      el.querySelector('[role="meter"]')?.getAttribute("aria-valuenow"),
    ).toBe("1000");
    expect(el.textContent).toContain("Cellar");
  },
);

it("clears retained temperature history on a live refresh without waiting for polling", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T12:00:00Z"));
  const data = initial();
  data.settings.distribution = "floor";
  data.settings.flow = {
    device: "pipes",
    capability: "one",
    intervalMinutes: null,
  };
  data.canReadSensors = data.canReadHistory = true;
  const { el, call, history, subscribe, render } = mount(data);
  history.mockResolvedValueOnce({
    times: [Date.now() - 600000, Date.now() - 300000],
    flow: [31, 32],
    back: [],
    outside: [],
    disabled: [],
  });
  await render();
  expect(el.querySelector('[aria-label="Temperature history"]')).not.toBeNull();
  history.mockResolvedValue({
    times: [],
    flow: [],
    back: [],
    outside: [],
    disabled: ["flow"],
  });
  await act(async () => subscribe.mock.calls[0]![0].refresh?.());
  expect(history).toHaveBeenCalledTimes(2);
  expect(
    call.mock.calls.filter(([id]) => id === "energy.overview"),
  ).toHaveLength(2);
  expect(el.querySelector('[aria-label="Temperature history"]')).toBeNull();
  expect(el.textContent).toContain("Flow · Sensor history is off.");
});
