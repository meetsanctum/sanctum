// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceStatistics,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { assert, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { historyWords } from "../src/device-history-words";
import { deferred } from "./deferred";
import { deviceDetailFixture } from "./device-detail-fixture";
import {
  device,
  plug,
  reading,
  thermostat,
  thermostatCapability,
} from "./device-tiles-fixtures";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

const state: ThermostatState = {
  mode: "heat",
  temperature: 17.5,
  heatTarget: 21,
  coolTarget: null,
  action: "heating",
};
const view = deviceDetailFixture({
  devices: [thermostat("radiator", "Office Radiator", "office", state)],
});

const slider = () => view.dialog().querySelector('[role="slider"]')!;
const target = () => slider().getAttribute("aria-valuenow");
const labelled = (label: string) =>
  view
    .dialog()
    .querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const press = (label: string) => act(async () => labelled(label).click());

it("sends the last queued target once when the detail closes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await view.open("radiator/thermostat");

  await press("Raise the target to 21.5°");
  await press("Raise the target to 22°");
  expect(view.posted()).toEqual([]);

  await view.render("radiator/thermostat", { open: false });
  expect(view.posted()).toEqual([
    {
      device: "radiator",
      capability: "thermostat",
      command: { heatTarget: 22 },
    },
  ]);
  await act(async () => vi.advanceTimersByTime(500));
  expect(view.posted()).toHaveLength(1);
});

it("shows the requested target through a slow delivery and confirmation", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const response = deferred<CapabilityInfo>();
  const original = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation((path, init) =>
    path === "/api/devices/command" ? response.promise : original(path, init),
  );
  await view.open("radiator/thermostat");

  await press("Raise the target to 21.5°");
  await act(async () => vi.advanceTimersByTime(4_000));
  expect(view.posted()).toHaveLength(1);
  expect(target()).toBe("21.5");

  const confirmed = { ...state, heatTarget: 21.5 };
  const capability = thermostatCapability(confirmed);
  assert(capability.kind === "thermostat");
  await act(async () =>
    response.resolve({
      ...capability,
      observed: state,
      desired: { heatTarget: 21.5 },
      sync: "pending",
    }),
  );
  await act(async () => vi.advanceTimersByTime(5_000));
  expect(target()).toBe("21.5");

  await act(async () =>
    view.live.publish({
      type: "device",
      id: "radiator",
      device: thermostat("radiator", "Office Radiator", "office", confirmed),
    }),
  );
  expect(target()).toBe("21.5");
});

it("sends the target for the thermostat and restores the report if refused", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  view.devices = [
    device("radiator", "Office Radiator", "office", [
      plug("relay", false),
      thermostatCapability(state),
    ]),
  ];
  const original = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (path === "/api/devices/command") throw new Error("Command refused");
    return original(path, init);
  });
  await view.open("radiator/thermostat");

  await press("Raise the target to 21.5°");
  expect(target()).toBe("21.5");
  await act(async () => vi.advanceTimersByTime(500));

  expect(view.posted()).toEqual([
    {
      device: "radiator",
      capability: "thermostat",
      command: { heatTarget: 21.5 },
    },
  ]);
  expect(target()).toBe("21");
  expect(view.dialog().querySelector('[role="alert"]')?.textContent).toBe(
    "Office Radiator didn't take 21.5°.",
  );
});

it("previews a drag and sends it once on release without switching tabs", async () => {
  await view.open("radiator/thermostat");
  slider().parentElement!.getBoundingClientRect = () =>
    new DOMRect(0, 0, 300, 284);
  const pointer = (type: string, clientX: number, clientY: number) =>
    act(async () => {
      slider().dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          clientX,
          clientY,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
        }),
      );
    });

  await pointer("pointerdown", 224, 55);
  await pointer("pointermove", 150, 30);
  expect(target()).toBe("17.5");
  expect(view.posted()).toEqual([]);

  await pointer("pointerup", 150, 30);
  expect(view.posted()).toEqual([
    {
      device: "radiator",
      capability: "thermostat",
      command: { heatTarget: 17.5 },
    },
  ]);
  expect(view.tabs()).toContainEqual(["Thermostat", "true"]);
});

const now = new Date("2026-10-31T12:00:00.000Z");
const statistics = (
  query: URLSearchParams,
  kind: DeviceStatistics["kind"],
  fields: DeviceStatistics["fields"],
): DeviceStatistics => ({
  device: query.get("device")!,
  capability: query.get("capability")!,
  kind,
  period: query.get("period") === "hour" ? "hour" : "5m",
  from: query.get("from")!,
  to: query.get("to")!,
  kept: true,
  fields,
});

function answerStatistics(
  answer: (query: URLSearchParams) => DeviceStatistics,
) {
  const original = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation((path, init) =>
    path.startsWith("/api/history/statistics?")
      ? Promise.resolve().then(() =>
          answer(new URL(path, "http://core").searchParams),
        )
      : original(path, init),
  );
}

it("refreshes mounted Readings when history is disabled and kept again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  let kept = true;
  answerStatistics((query) => ({
    ...statistics(query, "thermostat", {
      temperature: kept
        ? [
            {
              start: "2026-10-31T10:55:00.000Z",
              mean: 19,
              min: 19,
              max: 19,
              seconds: 300,
            },
          ]
        : [],
    }),
    kept,
  }));
  await view.open("radiator/thermostat");
  await press("Readings");
  const chart = () =>
    view
      .dialog()
      .querySelector('[aria-label="Temperature over the last 24 hours"]');
  const readings = chart()!.closest("section")!;
  expect(readings.querySelector("ul")?.textContent).toContain("19°");
  const requests = () =>
    vi
      .mocked(coreJson)
      .mock.calls.filter(([path]) =>
        path.startsWith("/api/history/statistics?"),
      );

  for (const choice of [false, true]) {
    const before = requests().length;
    kept = choice;
    await act(async () =>
      view.live.publish({ type: "history.kept", device: "radiator", kept }),
    );
    expect(requests()).toHaveLength(before + 2);
    expect(readings.isConnected).toBe(true);
    expect(readings.textContent?.includes(historyWords.en.notKept)).toBe(!kept);
    expect(Boolean(chart())).toBe(kept);
    if (kept)
      expect(readings.querySelector("ul")?.textContent).toContain("19°");
  }
});

it("charts the selected thermostat's recorded temperatures when there is no separate sensor", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  view.devices = [
    device("radiator", "Office Radiator", "office", [
      thermostatCapability({ ...state, temperature: 25 }),
      { ...thermostatCapability(state), id: "bedroom" },
    ]),
  ];
  answerStatistics((query) => {
    const hourly = query.get("period") === "hour";
    const value = hourly ? 18 : 19;
    return statistics(query, "thermostat", {
      temperature:
        query.get("capability") === "bedroom"
          ? [
              {
                start: hourly
                  ? "2026-10-30T13:00:00.000Z"
                  : "2026-10-31T10:55:00.000Z",
                mean: value,
                min: value,
                max: value,
                seconds: hourly ? 3_600 : 300,
              },
            ]
          : [],
    });
  });

  await view.open("radiator/bedroom");
  await press("Readings");

  const chart = (label: string) =>
    view.dialog().querySelector(`[role="group"][aria-label="${label}"]`);
  expect(
    chart("Temperature over the last 24 hours")?.parentElement?.querySelector(
      "ul",
    )?.textContent,
  ).toContain("19°");
  expect(
    chart(
      "Temperature, each day's lowest and highest",
    )?.parentElement?.querySelector("ul")?.textContent,
  ).toContain("18°");
});

it("draws cooling history and its target within the Readings scale", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(520);
  view.devices = [
    device("radiator", "Office Thermostat", "office", [
      thermostatCapability(
        {
          ...state,
          mode: "cool",
          temperature: 19,
          coolTarget: 28,
          action: "idle",
        },
        ["off", "heat", "cool", "auto"],
      ),
    ]),
  ];
  answerStatistics((query) => {
    const period = (value: number) => [
      {
        start: "2026-10-31T11:55:00.000Z",
        mean: value,
        min: value,
        max: value,
        seconds: 300,
      },
    ];
    return statistics(query, "thermostat", {
      temperature: period(19),
      cooling: period(1),
      coolTarget: period(28),
    });
  });

  await view.open("radiator/thermostat");
  await press("Readings");
  const chart = view
    .dialog()
    .querySelector(
      '[role="group"][aria-label="Temperature over the last 24 hours"]',
    )!;
  const svg = chart.querySelector("svg")!;
  const span = svg.querySelector('rect[data-colour="sky"]')!;
  expect(span).not.toBeNull();
  expect(Number(span.getAttribute("width"))).toBeGreaterThan(0);
  expect(Number(span.getAttribute("width"))).toBeLessThan(
    Number(svg.getAttribute("width")),
  );
  expect(span.getAttribute("height")).toBe(svg.getAttribute("height"));
  const target = [...svg.querySelectorAll('g[stroke-dasharray="4 4"]')]
    .find((each) => each.classList.contains("stroke-(--sky-on-carbon)"))
    ?.querySelector("path");
  expect(target).toBeTruthy();
  // The target is above every measured temperature, inside the plot rather
  // than clipped to its top. Its Sky dash must use the expanded scale.
  const y = Number(/^M\S+ ([\d.]+)/.exec(target!.getAttribute("d")!)?.[1]);
  expect(y).toBeGreaterThan(0);
  expect(y).toBeLessThan(Number(svg.getAttribute("height")));
  const reading = chart.closest("section")!;
  expect(reading.textContent).toContain("Cooled 5 min");
  expect(reading.textContent).toContain("Cooling target");
});

it("loads separate heating history only on Readings and reports a failed request", async () => {
  vi.useFakeTimers();
  view.devices = [
    device("radiator", "Office Radiator", "office", [
      thermostatCapability(state),
      reading("temperature", 18.5),
    ]),
  ];
  const heating = vi.fn(() => {
    throw new Error("History unavailable");
  });
  answerStatistics((query) => {
    if (query.get("capability") === "thermostat") heating();
    return statistics(query, "sensor", { value: [] });
  });

  await view.open("radiator/thermostat");
  // Readings mounts after the first paint even while it is hidden.
  await act(async () => vi.advanceTimersByTime(20));
  const readings = view
    .dialog()
    .querySelector('[role="tabpanel"][id$="-readings"]');
  expect(
    readings?.querySelector(
      '[aria-label="Temperature over the last 24 hours"]',
    ),
  ).toBeTruthy();
  await act(async () => vi.advanceTimersByTime(300_000));
  expect(heating).not.toHaveBeenCalled();

  await press("Readings");
  expect(heating).toHaveBeenCalledTimes(1);
  expect(readings?.textContent).toContain(
    "Its history can't be read right now.",
  );
  await act(async () => vi.advanceTimersByTime(300_000));
  expect(heating).toHaveBeenCalledTimes(2);

  await press("Thermostat");
  await act(async () => vi.advanceTimersByTime(300_000));
  expect(heating).toHaveBeenCalledTimes(2);
});

it.each(["kept", "disabled", "unavailable"])(
  "says a sensor error under a temperature it can't have with history %s",
  async (history) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    view.devices = [
      device("radiator", "Office Radiator", "office", [
        {
          ...thermostatCapability({ ...state, temperature: null }),
          readingError: true,
        },
      ]),
    ];
    answerStatistics((query) => {
      if (history === "unavailable") throw new Error("History unavailable");
      return {
        ...statistics(query, "thermostat", { temperature: [] }),
        kept: history !== "disabled",
      };
    });

    await view.open("radiator/thermostat");
    await press("Readings");

    const reading = [...view.dialog().querySelectorAll("section")].find(
      (each) => each.querySelector("h3")?.textContent === "Temperature",
    )!;
    expect(
      [...reading.querySelectorAll("p")]
        .slice(0, 2)
        .map((each) => each.textContent),
    ).toEqual(["–", "Sensor error"]);
    if (history === "disabled") {
      expect(reading.textContent).toContain(
        "doesn't keep this device's history",
      );
    } else if (history === "unavailable") {
      expect(reading.textContent).toContain(
        "Its history can't be read right now.",
      );
    }
  },
);
