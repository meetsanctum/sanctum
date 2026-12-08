// @vitest-environment jsdom
import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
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
function keepHistory(lastHour: number) {
  const hour = 3_600_000;
  const base = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (!path.startsWith("/api/history/")) return base(path, init);
    const query = new URL(path, "http://core").searchParams;
    const capability = query.get("capability");
    return {
      device: query.get("device"),
      capability,
      kind: capability === "meter" ? "power" : "switch",
      from: query.get("from"),
      to: query.get("to"),
      kept: true,
      period: query.get("period"),
      states:
        capability === "meter"
          ? [
              {
                at: new Date(lastHour + hour).toISOString(),
                availability: "online",
                state: { power: 2000, energy: 10 },
              },
            ]
          : [],
      fields:
        capability === "meter"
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

  const energy = [...dialog().querySelectorAll("section")].find(
    (section) => section.querySelector("h3")?.textContent === "Energy",
  );
  // The hour's 0.3 kWh and the 0.5 kWh it counted since.
  expect(energy?.querySelector("p")?.textContent).toBe("0.8 kWh today");
  expect(
    energy?.querySelector('[role="group"]')?.getAttribute("aria-label"),
  ).toBe("How much energy it used each day");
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
