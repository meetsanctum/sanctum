// @vitest-environment jsdom
import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { historyWords } from "../src/device-history-words";
import { deviceDetailFixture } from "./device-detail-fixture";
import { plugOn } from "./place-pages-fixtures";

// A plug that measures: its page says what it draws after On, and its
// History what it used each day.

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

const view = deviceDetailFixture();
const { dialog, open } = view;

const meter = (
  state: { power: number; energy?: number } | null,
  energy = true,
): CapabilityInfo => ({
  id: "meter",
  kind: "power",
  features: { energy },
  state,
  observed: state,
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
});

const measuring = (
  on: boolean,
  state: { power: number; energy?: number } | null,
  extra: Partial<DeviceInfo> = {},
): DeviceInfo => {
  const plug = plugOn(on);
  return {
    ...plug,
    type: "plug",
    capabilities: [...plug.capabilities, meter(state)],
    ...extra,
  };
};

// What the power button says under it.
const said = () =>
  dialog().querySelector("button[aria-pressed]")?.nextElementSibling
    ?.textContent;

it("says what it draws after On, rounded to a watt", async () => {
  view.devices = [measuring(true, { power: 42.4, energy: 3 })];
  await open("plug/power");
  expect(said()).toBe("On · Using 42 W");
});

it("says a tenth of a watt under 10 W, and none under one", async () => {
  view.devices = [measuring(true, { power: 4.56 })];
  await open("plug/power");
  expect(said()).toBe("On · Using 4.6 W");

  view.devices = [measuring(true, { power: 0.4 })];
  await act(async () => view.live.refresh());
  expect(said()).toBe("On · Not using power");
});

it("says nothing more while it is off, offline or hasn't said", async () => {
  view.devices = [measuring(false, { power: 0 })];
  await open("plug/power");
  expect(said()).toBe("Off");

  view.devices = [measuring(true, null)];
  await act(async () => view.live.refresh());
  expect(said()).toBe("On");

  view.devices = [measuring(true, { power: 30 }, { availability: "offline" })];
  await act(async () => view.live.refresh());
  expect(said()).toBe("Offline");
});

it("says what a fridge that must stay on draws", async () => {
  view.devices = [
    measuring(
      true,
      { power: 85 },
      { type: "fridge", shownAs: "fridge", ownType: "plug" },
    ),
  ];
  await open("plug/power");
  expect(dialog().textContent).toContain("On · Using 85 W");
});

it("leaves it out for a device with two switches, which it measures together", async () => {
  const plug = measuring(true, { power: 42 });
  view.devices = [
    {
      ...plug,
      capabilities: [
        ...plug.capabilities,
        { ...plug.capabilities[0]!, id: "power2" },
      ],
    },
  ];
  await open("plug/power");
  expect(dialog().textContent).not.toContain("Using");
});

// History that the household keeps: the plug's switch with no changes, and
// its meter's hour from `lastHour`, 0.3 kWh, and its count since, 10 kWh.
function keepHistory(
  lastHour: number,
  options: {
    readings?: { at: number; energy: number }[];
    noRollups?: boolean;
    kept?: boolean;
  } = {},
) {
  const hour = 3_600_000;
  const readings = options.readings ?? [{ at: lastHour + hour, energy: 10 }];
  const base = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (!path.startsWith("/api/history/")) return base(path, init);
    const query = new URL(path, "http://core").searchParams;
    const capability = query.get("capability");
    const from = Date.parse(query.get("from")!);
    const to = Date.parse(query.get("to")!);
    const before = readings.filter((reading) => reading.at <= from).at(-1);
    const states = [
      ...(before ? [before] : []),
      ...readings.filter((reading) => reading.at > from && reading.at <= to),
    ];
    return {
      device: query.get("device"),
      capability,
      kind: capability === "meter" ? "power" : "switch",
      from: query.get("from"),
      to: query.get("to"),
      kept: options.kept ?? true,
      period: query.get("period"),
      states:
        capability === "meter"
          ? states.map((reading) => ({
              at: new Date(reading.at).toISOString(),
              availability: "online",
              state: { power: 2000, energy: reading.energy },
            }))
          : [],
      fields:
        capability === "meter" && !options.noRollups
          ? {
              energy: [
                {
                  start: new Date(lastHour).toISOString(),
                  mean: 0.3,
                  min: 0.3,
                  max: 0.3,
                  seconds: 3600,
                },
              ],
            }
          : {},
    };
  });
}

// Opens the plug's History.
const showHistory = () =>
  act(async () =>
    dialog()
      .querySelector<HTMLButtonElement>("[role=tab][aria-label=History]")!
      .click(),
  );

const energyPart = () =>
  [...dialog().querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === "Energy",
  )!;

it("adds what it used each day to its History", async () => {
  // Midday, so the hour before is today's on the home's clock.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T12:30:00Z"));
  const now = Date.now();
  const hour = 3_600_000;
  const lastHour = Math.floor(now / hour) * hour - hour;
  view.devices = [measuring(true, { power: 2000, energy: 10.5 })];
  keepHistory(lastHour);
  await open("plug/power");
  await showHistory();
  await act(async () => {});

  const energy = energyPart();
  // The hour's 0.3 kWh and the 0.5 kWh it counted since.
  expect(energy?.querySelector("p")?.textContent).toBe("0.8 kWh today");
  expect(
    energy?.querySelector('[role="group"]')?.getAttribute("aria-label"),
  ).toBe("How much energy it used each day");
});

it("includes the rise at the boundary after the last completed hour", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T13:30:00Z"));
  const boundary = Date.parse("2026-12-08T13:00:00Z");
  keepHistory(boundary - 3_600_000, {
    readings: [
      { at: boundary - 60_000, energy: 10 },
      { at: boundary, energy: 11 },
      { at: boundary + 60_000, energy: 11.2 },
    ],
  });
  view.devices = [measuring(true, { power: 2000, energy: 11.2 })];
  await open("plug/power");
  await showHistory();
  await act(async () => {});
  expect(energyPart().querySelector("p")?.textContent).toBe("1.5 kWh today");
});

it("keeps live usage over a reset and offline until History includes it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T12:30:00Z"));
  const lastHour = Date.parse("2026-12-08T11:00:00Z");
  const readings = [{ at: lastHour + 3_600_000, energy: 10 }];
  keepHistory(lastHour, { readings });
  view.devices = [measuring(true, { power: 2000, energy: 10.5 })];
  await open("plug/power");
  await showHistory();
  await act(async () => {});
  expect(energyPart().querySelector("p")?.textContent).toBe("0.8 kWh today");

  vi.setSystemTime(new Date("2026-12-08T12:31:00Z"));
  view.devices = [measuring(true, { power: 2000, energy: 0.25 })];
  await act(async () => view.live.refresh());
  expect(energyPart().querySelector("p")?.textContent).toBe("1.1 kWh today");

  view.devices = [
    measuring(true, { power: 2000, energy: 0.25 }, { availability: "offline" }),
  ];
  await act(async () => view.live.refresh());
  expect(energyPart().querySelector("p")?.textContent).toBe("1.1 kWh today");

  readings.push(
    { at: Date.parse("2026-12-08T12:30:00Z"), energy: 10.5 },
    { at: Date.parse("2026-12-08T12:31:00Z"), energy: 0.25 },
  );
  // Showing the window again refreshes History without remounting the part.
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(energyPart().querySelector("p")?.textContent).toBe("1.1 kWh today");

  vi.setSystemTime(new Date("2026-12-08T12:32:00Z"));
  view.devices = [measuring(true, { power: 2000, energy: 0.5 })];
  await act(async () => view.live.refresh());
  expect(energyPart().querySelector("p")?.textContent).toBe("1.3 kWh today");
});

it("leaves days before a new meter's first reading unknown", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T12:30:00Z"));
  const lastHour = Date.parse("2026-12-08T11:00:00Z");
  keepHistory(lastHour, { noRollups: true });
  view.devices = [measuring(true, { power: 2000, energy: 10 })];
  await open("plug/power");
  await showHistory();
  await act(async () => {});
  const days = [...energyPart().querySelectorAll("li")];
  expect(days).toHaveLength(7);
  expect(
    days.slice(0, 6).every((day) => day.textContent?.endsWith("Not known")),
  ).toBe(true);
  expect(days[6]?.textContent).toMatch(/0 kWh$/);
  expect(energyPart().querySelector("p")?.textContent).toBe("0 kWh today");
});

it("has no Energy part for a plug that doesn't count its energy", async () => {
  const plug = plugOn(true);
  view.devices = [
    {
      ...plug,
      type: "plug",
      capabilities: [...plug.capabilities, meter({ power: 5 }, false)],
    },
  ];
  keepHistory(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3_600_000);
  await open("plug/power");
  await showHistory();
  await act(async () => {});
  expect(dialog().textContent).toContain("Last 7 days");
  expect(dialog().textContent).not.toContain("Energy");
});

// A device that only measures, such as a meter in a fuse box: no switch, so
// its status says what it draws and its History is its Energy.
const meterAlone = (
  state: { power: number; energy?: number },
  energy = true,
): DeviceInfo => ({
  ...plugOn(true),
  type: "unknown",
  capabilities: [meter(state, energy)],
});

it("says what a meter alone draws as its status, and has its Energy as its History", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T12:30:00Z"));
  view.devices = [meterAlone({ power: 230, energy: 10.5 })];
  keepHistory(Date.parse("2026-12-08T11:00:00Z"));
  await open("plug/");
  expect(dialog().textContent).toContain("Using 230 W");
  await showHistory();
  await act(async () => {});
  expect(energyPart().querySelector("p")?.textContent).toBe("0.8 kWh today");
  expect(dialog().textContent).not.toContain("Last 24 hours");
});

it("says a meter alone's History isn't kept where the household keeps none", async () => {
  view.devices = [meterAlone({ power: 230, energy: 10.5 })];
  keepHistory(Date.now(), { kept: false });
  await open("plug/");
  await showHistory();
  await act(async () => {});
  expect(dialog().textContent).toContain(historyWords.en.notKept);
});

it("refreshes a meter alone's mounted History when history is disabled and kept again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T12:30:00Z"));
  const device = meterAlone({ power: 230, energy: 10.5 });
  view.devices = [device];
  const options = { kept: true };
  keepHistory(Date.parse("2026-12-08T11:00:00Z"), options);
  await open("plug/");
  await showHistory();
  const history = dialog().querySelector('[role=tabpanel][id$="-history"]')!;
  expect(energyPart().querySelector("p")?.textContent).toBe("0.8 kWh today");
  const requests = (kind: string) =>
    vi
      .mocked(coreJson)
      .mock.calls.filter(([path]) => path.startsWith(`/api/history/${kind}?`));

  for (const kept of [false, true]) {
    const states = requests("states").length;
    const statistics = requests("statistics").length;
    options.kept = kept;
    await act(async () =>
      view.live.publish({ type: "history.kept", device: device.id, kept }),
    );
    expect(requests("states")).toHaveLength(states + 1);
    expect(requests("statistics")).toHaveLength(statistics + 1);
    expect(history.isConnected).toBe(true);
    expect(history.textContent?.includes(historyWords.en.notKept)).toBe(!kept);
    if (kept)
      expect(energyPart().querySelector("p")?.textContent).toBe(
        "0.8 kWh today",
      );
  }
});

it("gives a meter alone that doesn't count no History", async () => {
  view.devices = [meterAlone({ power: 0.4 }, false)];
  await open("plug/");
  expect(dialog().textContent).toContain("Not using power");
  expect(dialog().querySelector("[role=tab][aria-label=History]")).toBeNull();
});
