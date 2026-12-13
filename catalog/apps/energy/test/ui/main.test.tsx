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
  await select("source", "pump");
  await enter("sourceName", "Utility pump");
  await select("distribution", "floor");
  await enter("distributionName", "Downstairs");
  await select("Flow", JSON.stringify([flow.device, flow.capability]));
  await select("Return", JSON.stringify([back.device, back.capability]));
  await select("distribution", "radiators");
  await select("Outside temperature", "weather");
  await press("Save");
  expect(call).toHaveBeenNthCalledWith(2, "energy.overview", {
    weatherHistory: false,
    previewWeather: true,
  });
  expect(call).toHaveBeenNthCalledWith(3, "energy.update", {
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
  expect(call).toHaveBeenNthCalledWith(4, "energy.overview", {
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
    await enter("sourceName", "");
    await select("source", "");
    await enter("distributionName", "");
    if (storage !== "none") await select("distribution", "");
    await enter("Reserve (L)", "4000");
    await press("Save");
    expect(call).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "The reserve must be below capacity.",
    );
    await enter("tankName", "");
    await select("storage", storage);
    await press("Save");
    expect(call).toHaveBeenNthCalledWith(2, "energy.update", {
      revision: 7,
      change: {
        type: "setup",
        settings: {
          ...data.settings,
          source: null,
          distribution: storage === "none" ? "floor" : null,
          distributionName: storage === "none" ? "Floor heating" : "Heating",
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

it("uses type placeholders, requires a storage choice once and keeps heating-only settings", async () => {
  const data = initial();
  data.revision = 0;
  data.entries = [];
  data.settings = {
    ...data.settings,
    source: null,
    sourceName: "Wärmequelle",
    distributionName: "Heat Distribution",
    storage: null,
  };
  const { el, press, render, select, call, enter } = mount(data);
  await render();
  await press("Set up Energy");
  expect([...el.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
    "Heat Source",
    "Heat Distribution",
    "Storage",
  ]);
  expect(el.textContent).not.toMatch(
    /Reporting interval|Done|Other Systems|App Permissions/,
  );
  await select("source", "oil");
  await select("distribution", "floor");
  const input = (name: string) =>
    el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  expect(input("sourceName").value).toBe("");
  expect(input("sourceName").placeholder).toBe("Oil boiler");
  expect(input("distributionName").placeholder).toBe("Floor heating");
  await enter("sourceName", "Loft");
  await select("source", "pump");
  expect(input("sourceName").value).toBe("Loft");
  expect(input("sourceName").placeholder).toBe("Heat pump");
  await enter("sourceName", "  ");
  await press("Save");
  expect(call).toHaveBeenCalledTimes(1);
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "To track heating only, select None.",
  );
  expect(document.activeElement).toBe(
    el.querySelector('select[name="storage"]'),
  );
  await select("storage", "none");
  expect(el.querySelector('[role="alert"]')).toBeNull();
  await press("Save");
  expect(call).toHaveBeenCalledWith("energy.update", {
    revision: 0,
    change: {
      type: "setup",
      settings: {
        ...data.settings,
        source: "pump",
        sourceName: "Heat pump",
        distribution: "floor",
        distributionName: "Floor heating",
      },
    },
  });
  expect(el.querySelector("#heat")?.parentElement?.textContent).toBe(
    "Floor heating",
  );
  await press("Edit");
  expect(input("sourceName").value).toBe("");
  expect(input("distributionName").value).toBe("");
  expect(el.querySelector<HTMLSelectElement>('[name="storage"]')?.value).toBe(
    "none",
  );
  await select("distribution", "radiators");
  await press("Save");
  expect(el.querySelector("#heat")?.textContent).toBe("Radiators");
});

it("previews sensor changes without replacing the draft or accepting a newer revision", async () => {
  const data = initial();
  data.settings.distribution = "floor";
  data.canReadSensors = true;
  data.sensors = [
    {
      device: "pipe",
      capability: "temp",
      name: "Pipe",
      intervalMinutes: null,
      at: null,
      available: true,
      value: 28.6,
    },
  ];
  const { el, call, press, render, select, enter, subscribe } = mount(data);
  await render();
  await press("Settings");
  const pipe = JSON.stringify(["pipe", "temp"]);
  for (const label of ["Flow", "Return", "Outside temperature"])
    await select(label, pipe);
  const selected = () =>
    [...el.querySelectorAll("option:checked")]
      .map((o) => o.textContent)
      .filter((v) => v?.startsWith("Pipe"));
  expect(selected()).toEqual(Array(3).fill("Pipe · 28.6°C"));
  await press("Save");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "Choose separate flow and return sensors.",
  );
  expect(document.activeElement).toBe(el.querySelector('[name="back"]'));
  await select("Return", "");
  await enter("distributionName", "Downstairs");
  call.mockResolvedValueOnce({
    ...data,
    revision: 8,
    sensors: [{ ...data.sensors[0]!, value: 29.2 }],
  });
  await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
  expect(selected()).toEqual(Array(2).fill("Pipe · 29.2°C"));
  call.mockRejectedValueOnce(new Error("conflict"));
  await press("Save");
  expect(call).toHaveBeenLastCalledWith(
    "energy.update",
    expect.objectContaining({ revision: 7 }),
  );
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t save Energy settings",
  );
  expect(
    el.querySelector<HTMLInputElement>('[name="distributionName"]')?.value,
  ).toBe("Downstairs");
  await press("Cancel");
  expect(el.querySelector('[role="alert"]')).toBeNull();
});

it("clears failed preview readings, keeps choices and edits, and recovers on refresh", async () => {
  const data = initial();
  data.settings.distribution = "floor";
  data.canReadSensors = data.canReadWeather = true;
  data.weather = { at: new Date().toISOString(), value: 5.1 };
  data.sensors = ["Pipe", "Garden"].map((name, i) => ({
    device: name.toLowerCase(),
    capability: "temp",
    name,
    intervalMinutes: null,
    at: null,
    available: true,
    value: i ? 8.4 : 28.6,
  }));
  const { el, call, press, render, select, enter, subscribe } = mount(data);
  await render();
  await press("Settings");
  const pipe = JSON.stringify(["pipe", "temp"]);
  await select("Flow", pipe);
  await select("Outside temperature", "weather");
  await enter("distributionName", "Downstairs");
  const choices = () =>
    [
      ...el.querySelectorAll<HTMLOptionElement>(
        'select[name="outside"] option',
      ),
    ].map((option) => [option.value, option.textContent]);
  const expectDraft = () => {
    expect(el.querySelector<HTMLSelectElement>('[name="flow"]')?.value).toBe(
      pipe,
    );
    expect(el.querySelector<HTMLSelectElement>('[name="outside"]')?.value).toBe(
      "weather",
    );
    expect(
      el.querySelector<HTMLInputElement>('[name="distributionName"]')?.value,
    ).toBe("Downstairs");
  };
  expect(choices()).toEqual([
    ["weather", "Weather · 5.1°C"],
    ["none", "None"],
    [pipe, "Pipe · 28.6°C"],
    [JSON.stringify(["garden", "temp"]), "Garden · 8.4°C"],
  ]);
  call.mockRejectedValueOnce(new Error("preview unavailable"));
  await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
  expect(call).toHaveBeenLastCalledWith("energy.overview", {
    weatherHistory: false,
    previewWeather: true,
  });
  expect(choices()).toEqual([
    ["weather", "Weather · No reading"],
    ["none", "None"],
    [pipe, "Pipe · No reading"],
    [JSON.stringify(["garden", "temp"]), "Garden · No reading"],
  ]);
  expectDraft();
  expect(el.querySelector('[role="alert"]')).toBeNull();
  call.mockResolvedValueOnce({
    ...data,
    weather: { ...data.weather, value: 6.2 },
    sensors: data.sensors.map((sensor) => ({ ...sensor, value: 29.2 })),
  });
  await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
  expect(choices()).toEqual([
    ["weather", "Weather · 6.2°C"],
    ["none", "None"],
    [pipe, "Pipe · 29.2°C"],
    [JSON.stringify(["garden", "temp"]), "Garden · 29.2°C"],
  ]);
  expectDraft();
});

it.each(["device", "entity"] as const)(
  "refreshes unselected preview readings on a %s message",
  async (type) => {
    const data = initial();
    data.canReadSensors = data.canReadWeather = true;
    data.weather = { at: new Date().toISOString(), value: 5.1 };
    data.sensors = [
      {
        device: "garden",
        capability: "temp",
        name: "Garden",
        intervalMinutes: null,
        at: null,
        available: true,
        value: 8.4,
      },
    ];
    const { el, call, press, render, subscribe } = mount(data);
    await render();
    await press("Settings");
    const outside = el.querySelector<HTMLSelectElement>('[name="outside"]')!;
    expect(outside.value).toBe("none");
    const reading = () =>
      outside.querySelector(
        `option[value='${type === "device" ? JSON.stringify(["garden", "temp"]) : "weather"}']`,
      )?.textContent;
    expect(reading()).toBe(
      type === "device" ? "Garden · 8.4°C" : "Weather · 5.1°C",
    );
    call.mockClear();
    call.mockResolvedValueOnce({
      ...data,
      sensors: [{ ...data.sensors[0]!, value: 9.2 }],
      weather: { ...data.weather, value: 6.2 },
    });
    await act(async () =>
      subscribe.mock.calls.at(-1)![0].message?.(
        type === "device"
          ? { type, id: "garden", device: null }
          : {
              type,
              app: "sanctum.example",
              key: "forecast",
              entity: {
                app: "sanctum.example",
                key: "forecast",
                type: "weather.forecast",
                name: "Weather",
                state: {},
                updatedAt: new Date().toISOString(),
              },
              was: null,
            },
      ),
    );
    expect(call).toHaveBeenCalledExactlyOnceWith("energy.overview", {
      weatherHistory: false,
      previewWeather: true,
    });
    expect(reading()).toBe(
      type === "device" ? "Garden · 9.2°C" : "Weather · 6.2°C",
    );
    expect(outside.value).toBe("none");
  },
);

it.each([false, true])(
  "refreshes a newly discovered preview sensor with selection %s",
  async (selected) => {
    const data = initial();
    data.canReadSensors = true;
    const { el, call, press, render, select, subscribe } = mount(data);
    await render();
    const sensor = {
      device: "garden",
      capability: "temp",
      name: "Garden",
      intervalMinutes: null,
      at: null,
      available: true,
      value: 8.4,
    };
    call.mockResolvedValueOnce({ ...data, revision: 8, sensors: [sensor] });
    await press("Settings");
    const key = JSON.stringify([sensor.device, sensor.capability]);
    if (selected) await select("Outside temperature", key);
    const outside = el.querySelector<HTMLSelectElement>('[name="outside"]')!;
    const reading = () =>
      [...outside.options].find((option) => option.value === key)?.textContent;
    expect(reading()).toBe("Garden · 8.4°C");
    call.mockClear();
    call.mockResolvedValueOnce({
      ...data,
      revision: 8,
      sensors: [{ ...sensor, value: 9.2 }],
    });
    await act(async () =>
      subscribe.mock.calls.at(-1)![0].message?.({
        type: "device",
        id: sensor.device,
        device: null,
      }),
    );
    expect(call).toHaveBeenCalledExactlyOnceWith("energy.overview", {
      weatherHistory: false,
      previewWeather: true,
    });
    expect(reading()).toBe("Garden · 9.2°C");
    expect(outside.value).toBe(selected ? key : "none");
    await press("Save");
    expect(call).toHaveBeenCalledWith(
      "energy.update",
      expect.objectContaining({ revision: 7 }),
    );
  },
);

it("rejects setup without heat distribution or storage", async () => {
  const data = initial();
  data.revision = 0;
  data.entries = [];
  data.settings.storage = null;
  const { el, call, press, render, select } = mount(data);
  await render();
  await press("Set up Energy");
  await select("storage", "none");
  await press("Save");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "Choose a heat distribution type or add storage to start monitoring.",
  );
  expect(document.activeElement).toBe(
    el.querySelector('select[name="distribution"]'),
  );
  expect(call.mock.calls.some(([action]) => action === "energy.update")).toBe(
    false,
  );
});

it.each([
  [7199999, "Weather · 5.1°C"],
  [7200000, "Weather · Out of date"],
] as const)(
  "previews weather aged %s ms and marks retained offline sensor readings unavailable",
  async (age, weather) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T12:00:00Z"));
    const data = initial();
    data.settings.distribution = "floor";
    data.canReadSensors = data.canReadWeather = true;
    data.weather = { at: new Date(Date.now() - age).toISOString(), value: 5.1 };
    data.sensors = [
      {
        device: "pipe",
        capability: "temp",
        name: "Pipe",
        intervalMinutes: null,
        at: null,
        available: false,
        value: 28.6,
      },
    ];
    const { el, press, render, select } = mount(data);
    await render();
    await press("Settings");
    const pipe = JSON.stringify(["pipe", "temp"]);
    for (const label of ["Flow", "Return", "Outside temperature"])
      await select(label, pipe);
    expect(
      [...el.querySelectorAll("option:checked")]
        .map((option) => option.textContent)
        .filter((text) => text?.startsWith("Pipe")),
    ).toEqual(Array(3).fill("Pipe · Unavailable"));
    await select("Outside temperature", "weather");
    expect(
      el.querySelector('select[name="outside"] option:checked')?.textContent,
    ).toBe(weather);
  },
);

it("explains invalid numbers and avoids saving a hidden tank draft", async () => {
  const data = initial();
  data.entries = [];
  const { el, press, render, select, enter, call } = mount(data);
  await render();
  await press("Settings");
  await enter("capacity", "");
  await press("Save");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "tank capacity",
  );
  await select("storage", "battery");
  await enter("charge", "101");
  await press("Save");
  expect(el.querySelector('[role="alert"]')?.textContent).toContain(
    "between 0% and 100%",
  );
  expect(call).toHaveBeenCalledTimes(1);
  await enter("charge", "42");
  await press("Save");
  expect(el.textContent).toContain("42%");
});
