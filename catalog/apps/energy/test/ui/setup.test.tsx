// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import type { Snapshot } from "../../src/model";
import { initial, mount } from "./support";

function empty(): Snapshot {
  const data = initial();
  data.entries = [];
  data.revision = 0;
  data.settings = { ...data.settings, source: null, storage: null };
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
        storage: "tank",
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

it("saves edits as they are made and stops tracking only after asking", async () => {
  const { el, call, press, render } = mount();
  await render();
  await press("Edit Oil tank");
  expect(dialog()?.textContent).not.toContain("Step");
  await press("Increase Delivery time (days)");
  await press("Increase Delivery time (days)");
  const updates = () =>
    call.mock.calls.filter(([id]) => id === "energy.update");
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
    change: { settings: { storage: null, lead: 16 } },
  });
  expect(dialog()).toBeNull();
  expect(el.querySelector("h2")?.textContent).toBe(
    "What would you like to track?",
  );
});
