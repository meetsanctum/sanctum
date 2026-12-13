// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";
import { initial, mount } from "./support";

it.each([
  ["tank", "capacity", "", "tank capacity"],
  ["tank", "reserve", "-1", "reserve"],
  ["tank", "reserve", "4000", "reserve must be below capacity"],
  ["tank", "lead", "0", "delivery time"],
  ["battery", "batteryCapacity", "0", "battery capacity"],
  ["battery", "charge", "101", "between 0% and 100%"],
] as const)(
  "keeps the %s %s error beside its control before scrolling it into view (%s)",
  async (storage, field, value, reason) => {
    const data = initial();
    data.entries = [];
    data.settings.storage = storage;
    const { el, call, press, enter, render } = mount(data);
    await render();
    await press("Settings");
    await enter(field, value);
    const input = el.querySelector<HTMLInputElement>(`[name="${field}"]`)!;
    const group = input.closest("label")!.parentElement!;
    const scroll = vi.fn(() => {
      const notice = group.querySelector("#energy-problem");
      expect(notice?.textContent).toContain(reason);
      expect(input.getAttribute("aria-describedby")).toBe(notice?.id);
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(input);
    });
    group.scrollIntoView = scroll;
    await press("Save");
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "center" });
    expect(group.querySelectorAll("input, select")).toHaveLength(1);
    expect(input.closest("label")!.nextElementSibling?.id).toBe(
      "energy-problem",
    );
    expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(call).toHaveBeenCalledTimes(1);
    await enter(field, storage === "tank" ? "100" : "10");
    expect(el.querySelector("#energy-problem")).toBeNull();
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  },
);

it("keeps the missing storage choice notice below its card", async () => {
  const data = initial();
  data.revision = 0;
  data.entries = [];
  data.settings.storage = null;
  const { el, press, render } = mount(data);
  await render();
  await press("Set up Energy");
  const input = el.querySelector<HTMLSelectElement>('[name="storage"]')!;
  const section = input.closest("section")!;
  const scroll = vi.fn(() => {
    const notice = section.nextElementSibling;
    expect(notice?.id).toBe("energy-problem");
    expect(notice?.textContent).toContain(
      "To track heating only, select None.",
    );
    expect(input.getAttribute("aria-describedby")).toBe(notice?.id);
    expect(document.activeElement).toBe(input);
  });
  section.parentElement!.scrollIntoView = scroll;
  await press("Save");
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "center" });
  expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1);
});

it.each([false, true])(
  "clears overview errors on entering Settings with sensor previews %s",
  async (previews) => {
    const data = initial();
    data.canReadSensors = previews;
    const { el, call, press, render, subscribe } = mount(data);
    await render();
    call.mockRejectedValueOnce(new Error("overview unavailable"));
    await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    await press("Settings");
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.textContent).not.toContain("Couldn’t save Energy settings");
    call.mockRejectedValueOnce(new Error("save unavailable"));
    await press("Save");
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t save Energy settings",
    );
  },
);
