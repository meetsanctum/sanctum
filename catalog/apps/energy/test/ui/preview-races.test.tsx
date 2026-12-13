// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import type { Snapshot } from "../../src/model";
import { initial, mount } from "./support";

function deferred() {
  let resolve!: (value: Snapshot) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Snapshot>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it.each(["success", "failure"] as const)(
  "ignores stale preview %s after a newer preview and after Cancel",
  async (outcome) => {
    const data = initial();
    data.settings.distribution = "floor";
    data.settings.flow = {
      device: "pipe",
      capability: "temp",
      intervalMinutes: null,
    };
    data.settings.outside = "weather";
    data.canReadSensors = data.canReadWeather = true;
    data.weather = { at: new Date().toISOString(), value: 5.1 };
    data.sensors = [
      {
        ...data.settings.flow,
        name: "Pipe",
        at: null,
        available: true,
        value: 28.6,
      },
    ];
    const latest = {
      ...data,
      weather: { ...data.weather, value: 6.2 },
      sensors: [{ ...data.sensors[0]!, value: 29.2 }],
    };
    const { el, call, press, render, subscribe } = mount(data);
    const refresh = async () => {
      await act(async () => subscribe.mock.calls.at(-1)![0].refresh?.());
    };
    const settle = async (pending: ReturnType<typeof deferred>) => {
      await act(async () => {
        if (outcome === "success") pending.resolve(data);
        else pending.reject(new Error("preview unavailable"));
      });
    };
    await render();
    await press("Settings");
    const responses: Promise<Snapshot>[] = [];
    call.mockImplementation(async (action) => {
      if (action === "energy.overview") {
        const response = responses.shift();
        if (!response) throw new Error("Unexpected overview request");
        return response;
      }
      if (action === "energy.history")
        return { times: [], flow: [], back: [], outside: [], disabled: [] };
      throw new Error(action);
    });
    const older = deferred();
    const newer = deferred();
    responses.push(older.promise);
    await refresh();
    responses.push(newer.promise);
    await refresh();
    await act(async () => newer.resolve(latest));
    const expectPreview = () => {
      expect(
        el.querySelector('[name="flow"] option:checked')?.textContent,
      ).toBe("Pipe · 29.2°C");
      expect(
        el.querySelector('[name="outside"] option:checked')?.textContent,
      ).toBe("Weather · 6.2°C");
    };
    expectPreview();
    await settle(older);
    expectPreview();

    const pending = deferred();
    responses.push(pending.promise);
    await refresh();
    responses.push(Promise.resolve(latest));
    await press("Cancel");
    expect(
      call.mock.calls.filter(([action]) => action === "energy.overview").at(-1),
    ).toEqual(["energy.overview", { weatherHistory: false }]);
    const expectOverview = () => {
      expect(el.querySelector("form")).toBeNull();
      expect(el.textContent).toContain("Pipe · 29.2°");
      expect(el.textContent).toContain("Weather · 6.2°");
      expect(el.querySelector('[role="alert"]')).toBeNull();
    };
    expectOverview();
    await settle(pending);
    expectOverview();
  },
);
