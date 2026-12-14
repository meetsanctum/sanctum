// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import type { Snapshot } from "../../src/model";
import { initial, mount } from "./support";

function empty(): Snapshot {
  const data = initial();
  data.entries = [];
  data.revision = 0;
  data.settings = {
    ...data.settings,
    source: null,
    tank: false,
    battery: false,
  };
  return data;
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
async function type(name: string, value: string, blur = false) {
  const input = document.querySelector<HTMLInputElement>(
    `[role="dialog"] input[name="${name}"]`,
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    if (blur)
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}
async function choose(name: string, value: string) {
  const select = document.querySelector<HTMLSelectElement>(
    `[role="dialog"] select[name="${name}"]`,
  )!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

it("asks what to track in groups, with electricity coming soon and no Settings", async () => {
  const { el, render } = mount(empty());
  await render();
  expect(el.querySelector("h2")?.textContent).toBe(
    "What would you like to track?",
  );
  expect([...el.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Heating",
    "Storage",
    "Electricity",
  ]);
  const soon = [...el.querySelectorAll('[aria-disabled="true"]')];
  expect(soon.map((row) => row.textContent)).toEqual([
    "Home useComing soon",
    "Solar powerComing soon",
    "EV chargingComing soon",
  ]);
  expect(soon.some((row) => row.querySelector("button"))).toBe(false);
  expect(
    [...document.querySelectorAll("button")].map((b) => b.textContent),
  ).not.toContain("Settings");
});

it("adds heating in two steps and offers the rest in place", async () => {
  const data = empty();
  data.canReadSensors = true;
  const flow = { device: "pipes", capability: "one", intervalMinutes: null };
  const back = { ...flow, capability: "two" };
  data.sensors = [flow, back].map((part, i) => ({
    ...part,
    name: i ? "Cool pipe" : "Hot pipe",
    value: i ? 28 : 31,
    at: new Date().toISOString(),
    available: true,
  }));
  const { el, call, press, render } = mount(data);
  await render();
  await press("Set up Heating");
  expect(dialog()?.textContent).toContain("Step 1 of 2");
  await press("Heat pump");
  await press("Radiators");
  await press("Next");
  // Picked the wrong way round: the check offers to swap them.
  await choose("flow", JSON.stringify(["pipes", "two"]));
  await choose("back", JSON.stringify(["pipes", "one"]));
  expect(dialog()?.textContent).toContain("may be swapped");
  await press("Swap");
  expect(dialog()?.textContent).toContain("as it should be");
  await press("Add heating");
  const update = call.mock.calls.find(([id]) => id === "energy.update")!;
  expect(update[1]).toMatchObject({
    revision: 0,
    change: {
      type: "setup",
      settings: { source: "pump", distribution: "radiators", flow, back },
    },
  });
  expect(dialog()).toBeNull();
  expect(el.textContent).toContain("Also track");
  expect([...el.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Storage",
    "Electricity",
  ]);
});

it("adds an oil tank with its first reading in the home's currency", async () => {
  const { call, press, render } = mount(empty(), "EUR");
  await render();
  await press("Set up Oil tank");
  await press("3,000 L");
  await type("today", "1200");
  await press("Next");
  await press("Increase Reserve (L)");
  await type("unitCost", "1.1");
  await press("Add oil tank");
  const updates = call.mock.calls.filter(([id]) => id === "energy.update");
  expect(updates[0]![1]).toMatchObject({
    revision: 0,
    change: {
      type: "setup",
      settings: {
        tank: true,
        battery: false,
        capacity: 3000,
        reserve: 400,
        currency: "EUR",
      },
    },
  });
  expect(updates[1]![1]).toEqual({
    revision: 1,
    change: {
      type: "record",
      entry: {
        kind: "reading",
        date: "2026-12-12",
        level: { unit: "litres", value: 1200 },
        resolution: 0.1,
        correction: false,
        unitCost: 1.1,
      },
    },
  });
  expect(dialog()).toBeNull();
});

it.each([
  { charge: "65", savedCharge: 65 },
  { charge: "", savedCharge: null },
])(
  "adds a battery with charge $savedCharge after saving inputs on blur",
  async ({ charge, savedCharge }) => {
    const data = empty();
    data.settings.batteryCapacity = 13.5;
    const { call, press, render } = mount(data);
    await render();
    await press("Set up Battery");
    await type("batteryCapacity", "20.5", true);
    await press("Next");
    expect(
      dialog()!.querySelector<HTMLInputElement>('input[name="charge"]')!.value,
    ).toBe("");
    await type("charge", "65", true);
    if (charge === "") await type("charge", "", true);
    await press("Back");
    expect(
      dialog()!.querySelector<HTMLInputElement>(
        'input[name="batteryCapacity"]',
      )!.value,
    ).toBe("20.5");
    await press("Next");
    expect(
      dialog()!.querySelector<HTMLInputElement>('input[name="charge"]')!.value,
    ).toBe(charge);
    expect(
      call.mock.calls.filter(([id]) => id === "energy.update"),
    ).toHaveLength(0);
    await press("Add battery");
    expect(
      call.mock.calls
        .filter(([id]) => id === "energy.update")
        .map(([, input]) => input),
    ).toMatchObject([
      {
        revision: 0,
        change: {
          type: "setup",
          settings: {
            battery: true,
            batteryCapacity: 20.5,
            charge: savedCharge,
          },
        },
      },
    ]);
    expect(dialog()).toBeNull();
  },
);

it("keeps tank setup open when its first reading fails and saves one reading on retry", async () => {
  const { call, press, render } = mount(empty());
  const backend = call.getMockImplementation()!;
  let rejectReading = true;
  call.mockImplementation(async (action, input) => {
    if (
      action === "energy.update" &&
      (input as { change: { type: string } }).change.type === "record" &&
      rejectReading
    ) {
      rejectReading = false;
      throw new Error("Reading could not be saved");
    }
    return backend(action, input);
  });
  await render();
  await press("Set up Oil tank");
  await type("today", "1200");
  await press("Next");
  await press("Add oil tank");
  expect(dialog()).not.toBeNull();
  expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t save the change. Try again.",
  );
  expect(((await backend("energy.overview", {})) as Snapshot).entries).toEqual(
    [],
  );
  await press("Add oil tank");
  const updates = call.mock.calls.filter(([id]) => id === "energy.update");
  expect(
    updates.map(([, input]) => (input as { revision: number }).revision),
  ).toEqual([0, 1, 1]);
  expect(
    updates.filter(
      ([, input]) =>
        (input as { change: { type: string } }).change.type === "setup",
    ),
  ).toHaveLength(1);
  expect(updates.at(-1)![1]).toMatchObject({
    revision: 1,
    change: { type: "record" },
  });
  const saved = (await backend("energy.overview", {})) as Snapshot;
  expect(saved.entries).toEqual([
    {
      kind: "reading",
      date: "2026-12-12",
      level: { unit: "litres", value: 1200 },
      resolution: 0.1,
      correction: false,
      unitCost: null,
    },
  ]);
  expect(dialog()).toBeNull();
});

it("refreshes a stale sheet draft after a conflict so another edit can save", async () => {
  const data = initial();
  const { call, subscribe, press, render } = mount(data);
  await render();
  await press("Edit Oil tank");
  data.revision = 8;
  data.settings = { ...data.settings, reserve: 400 };
  await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
  await press("Increase Delivery time (days)");
  expect(
    call.mock.calls
      .filter(([id]) => id === "energy.update")
      .map(([, input]) => input),
  ).toMatchObject([
    { revision: 7, change: { settings: { reserve: 300, lead: 15 } } },
  ]);
  expect(dialog()!.querySelector('[role="alert"]')).not.toBeNull();
  expect(data.settings.reserve).toBe(400);
  await press("Increase Delivery time (days)");
  expect(
    call.mock.calls.filter(([id]) => id === "energy.update").at(-1)![1],
  ).toMatchObject({
    revision: 8,
    change: { settings: { reserve: 400, lead: 15 } },
  });
  expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
});

it("keeps a saved tank visible when an older load finishes before its first reading", async () => {
  const data = empty();
  const { el, call, subscribe, press, render } = mount(data);
  const backend = call.getMockImplementation()!;
  await render();
  await press("Set up Oil tank");
  await type("today", "1200");
  await press("Next");
  let finishLoad!: (data: Snapshot) => void;
  const loading = new Promise<Snapshot>((resolve) => {
    finishLoad = resolve;
  });
  call.mockImplementationOnce(() => loading);
  await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
  let finishReading!: () => void;
  const reading = new Promise<void>((resolve) => {
    finishReading = resolve;
  });
  call.mockImplementation(async (action, input) => {
    if (
      action === "energy.update" &&
      (input as { change: { type: string } }).change.type === "record"
    )
      await reading;
    return backend(action, input);
  });
  await press("Add oil tank");
  expect(el.querySelector("h2")?.textContent).not.toBe(
    "What would you like to track?",
  );
  await act(async () => finishLoad(data));
  expect(el.querySelector("h2")?.textContent).not.toBe(
    "What would you like to track?",
  );
  expect(el.textContent).toContain("Cellar");
  await act(async () => finishReading());
  expect(dialog()).toBeNull();
});

it("keeps identical heating sensors in the draft until they are distinct", async () => {
  const data = initial();
  data.settings.distribution = "floor";
  const flow = { device: "pipes", capability: "one", intervalMinutes: null };
  const back = { ...flow, capability: "two" };
  data.settings.flow = flow;
  data.settings.back = back;
  data.sensors = [flow, back].map((part, i) => ({
    ...part,
    name: i ? "Cool pipe" : "Hot pipe",
    value: i ? 28 : 31,
    at: new Date().toISOString(),
    available: true,
  }));
  const { call, press, render } = mount(data);
  await render();
  await press("Edit Heating");
  await choose("back", JSON.stringify(["pipes", "one"]));
  expect(dialog()!.querySelector('[role="alert"]')).not.toBeNull();
  await press("Radiators");
  expect(call.mock.calls.filter(([id]) => id === "energy.update")).toHaveLength(
    0,
  );
  await choose("flow", JSON.stringify(["pipes", "two"]));
  expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
  expect(
    call.mock.calls
      .filter(([id]) => id === "energy.update")
      .map(([, input]) => input),
  ).toMatchObject([
    {
      revision: 7,
      change: {
        settings: { distribution: "radiators", flow: back, back: flow },
      },
    },
  ]);
});

it.each([
  { part: "Heating", field: "distributionName", defaultName: "Floor heating" },
  { part: "Oil tank", field: "tankName", defaultName: "Oil tank" },
  { part: "Battery", field: "batteryName", defaultName: "Battery" },
])(
  "restores the default $part name when a custom name is cleared",
  async ({ part, field, defaultName }) => {
    const data = initial();
    data.settings.distribution = "floor";
    data.settings.distributionName = "Living room";
    if (part === "Battery") {
      data.settings.tank = false;
      data.settings.battery = true;
      data.entries = [];
    }
    const { call, press, render } = mount(data);
    await render();
    await press("Edit " + part);
    await type(field, "  ", true);
    expect(
      call.mock.calls.filter(([id]) => id === "energy.update").at(-1)![1],
    ).toMatchObject({
      revision: 7,
      change: { settings: { [field]: defaultName } },
    });
    if (part === "Heating") await press("Radiators");
    else if (part === "Oil tank") await press("Increase Delivery time (days)");
    else await type("batteryCapacity", "20", true);
    expect(
      call.mock.calls.filter(([id]) => id === "energy.update").at(-1)![1],
    ).toMatchObject({ revision: 8 });
    expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
  },
);

it("saves edits as they are made and stops tracking only after asking", async () => {
  const { el, call, press, render } = mount();
  await render();
  await press("Edit Oil tank");
  expect(dialog()?.textContent).not.toContain("Step");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const update = call.getMockImplementation()!;
  call.mockImplementationOnce(async (action, input) => {
    await pending;
    return update(action, input);
  });
  await press("Increase Delivery time (days)");
  await press("Increase Delivery time (days)");
  const updates = () =>
    call.mock.calls.filter(([id]) => id === "energy.update");
  expect(updates()).toHaveLength(1);
  await act(async () => release());
  expect(updates().map(([, input]) => input)).toMatchObject([
    { revision: 7, change: { settings: { lead: 15 } } },
    { revision: 8, change: { settings: { lead: 16 } } },
  ]);
  // The tank holds oil already: its size stays.
  expect(
    [...dialog()!.querySelectorAll('[role="radio"]')].every(
      (b) => (b as HTMLButtonElement).disabled,
    ),
  ).toBe(true);
  await press("Stop tracking");
  expect(updates()).toHaveLength(2);
  expect(dialog()?.textContent).toContain("Stop tracking this?");
  const stops = [...dialog()!.querySelectorAll("button")].filter(
    (b) => b.textContent === "Stop tracking",
  );
  await act(async () => stops.at(-1)!.click());
  expect(updates().at(-1)![1]).toMatchObject({
    revision: 9,
    change: { settings: { tank: false, lead: 16 } },
  });
  expect(dialog()).toBeNull();
  expect(el.querySelector("h2")?.textContent).toBe(
    "What would you like to track?",
  );
});

it("tracks a battery beside an oil tank", async () => {
  const { el, call, press, render } = mount();
  await render();
  expect([...el.querySelectorAll("h3")].map((h) => h.textContent)).toContain(
    "Storage",
  );
  await press("Add Battery");
  await press("Next");
  await press("Add battery");
  const update = call.mock.calls.filter(([id]) => id === "energy.update")[0]!;
  expect(update[1]).toMatchObject({
    change: { settings: { tank: true, battery: true } },
  });
  expect(el.querySelector('[role="meter"]')).not.toBeNull();
  expect(el.querySelector("#battery")?.textContent).toBe("Home");
});
