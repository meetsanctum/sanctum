// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import type { Entry } from "../../src/model";
import { initial, mount } from "./support";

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
