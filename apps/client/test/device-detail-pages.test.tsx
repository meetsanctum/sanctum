// @vitest-environment jsdom
import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { pressesApp } from "./device-detail-app-fixtures";
import { button, deviceDetailFixture } from "./device-detail-fixture";
import { motionCapability } from "./device-tiles-fixtures";
import { contactSensor, light, plug, sensor } from "./place-pages-fixtures";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

// A device's detail is the device's, whichever of its tiles opened it: the
// same pages in the same order, opening on the page of the tile pressed.

const presses = pressesApp(["devices.read:button"]);
const driver = pressesApp(["devices.register"]);
driver.info.id = "sanctum.example";
driver.info.name = "Example";
driver.info.provides.devicePages = [
  { id: "example.status", title: "Status", kinds: [], devices: "own" },
];

// A light with a button and a temperature sensor, as an ESPHome panel.
const panel: DeviceInfo = {
  ...light("panel", "Desk panel", "office", true),
  driver: driver.info.id,
  capabilities: [
    ...light("panel", "", null, true).capabilities,
    button,
    sensor("panel", "office", 22, 48).capabilities[0]!,
  ],
};

// A module with two relays.
const relay: DeviceInfo = {
  ...plug,
  id: "relay",
  name: "Relay",
  capabilities: [
    { ...plug.capabilities[0]!, id: "1" },
    {
      ...plug.capabilities[0]!,
      id: "2",
      state: { on: false },
      observed: { on: false },
    } as CapabilityInfo,
  ],
};

const view = deviceDetailFixture({
  devices: [panel, relay],
  apps: [presses],
  pageApps: [presses, driver],
});
const { dialog, open, posted, tabs } = view;

describe("a light with a button and a temperature sensor", () => {
  it.each([
    ["History", "Brightness", "light"],
    ["Readings", "Temperature", "temperature"],
  ])(
    "moves the %s chart clock only while its tab and window are shown",
    async (page, chart, capability) => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(new Date(2026, 9, 31, 12, 17));
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        520,
      );
      const visibility = vi
        .spyOn(document, "visibilityState", "get")
        .mockReturnValue("visible");
      const select = (label: string) =>
        dialog()
          .querySelector<HTMLButtonElement>(
            `[role="tab"][aria-label="${label}"]`,
          )!
          .click();
      const showWindow = (state: DocumentVisibilityState) =>
        act(async () => {
          visibility.mockReturnValue(state);
          document.dispatchEvent(new Event("visibilitychange"));
        });
      const advance = () => act(async () => vi.advanceTimersByTime(3 * 60_000));
      const tick = () =>
        dialog()
          .querySelector(`[aria-label="${chart} over the last 24 hours"]`)!
          .parentElement!.querySelector<HTMLElement>(
            'div[aria-hidden="true"] > span',
          )!.style.left;
      const history = vi.mocked(coreJson);
      const request = history.getMockImplementation()!;
      history.mockImplementation(async (path, init) => {
        const answer = await request(path, init);
        return path.startsWith("/api/history/")
          ? { ...(answer as object), kept: true }
          : answer;
      });
      await open("panel/light");
      await act(async () => select(page));
      const initial = tick();
      await advance();
      const beforeLeaving = tick();
      expect(beforeLeaving).not.toBe(initial);

      // Keep refresh responses pending so only the clock can move the axis.
      history.mockImplementation((path, init) =>
        path.startsWith("/api/history/")
          ? new Promise(() => {})
          : request(path, init),
      );
      await act(async () => select("Brightness"));
      await showWindow("hidden");
      await advance();
      await showWindow("visible");
      expect(tick()).toBe(beforeLeaving);
      await advance();
      expect(tick()).toBe(beforeLeaving);

      // The clock starts with the tab, before the deferred tint update.
      const startInterval = vi.spyOn(globalThis, "setInterval");
      await act(async () => {
        flushSync(() => select(page));
        expect(tabs()).toContainEqual([page, "true"]);
        expect(startInterval).toHaveBeenCalledWith(
          expect.any(Function),
          60_000,
        );
      });
      const beforeHiding = tick();
      expect(beforeHiding).not.toBe(beforeLeaving);
      await showWindow("hidden");
      await advance();
      expect(tick()).toBe(beforeHiding);

      history.mockClear();
      await showWindow("visible");
      expect(tick()).not.toBe(beforeHiding);
      expect(
        history.mock.calls.filter(
          ([path]) =>
            path.startsWith("/api/history/") &&
            path.includes(`capability=${capability}&`),
        ),
      ).toHaveLength(2);
    },
  );

  it.each([
    ["panel/light", "Brightness"],
    ["panel/temperature", "Readings"],
    ["panel/button", "Presses, from Presses"],
  ])(
    "has the same pages from each of its tiles, opening from %s on %s",
    async (tileKey, page) => {
      await open(tileKey);

      expect(dialog().querySelector("h2")?.textContent).toBe("Desk panel");
      expect(dialog().textContent).toContain("Office · 40%");
      expect(tabs()).toEqual(
        [
          "Brightness",
          "Readings",
          "Presses, from Presses",
          "History",
          "Activity",
          "Settings",
        ].map((each) => [each, each === page ? "true" : "false"]),
      );
    },
  );

  it("uses the primary light from Readings even when an auxiliary relay is listed first", async () => {
    view.devices = [
      {
        ...panel,
        capabilities: [
          { ...plug.capabilities[0]!, id: "relay" },
          ...panel.capabilities,
        ],
      },
    ];
    await open("panel/temperature");

    expect(dialog().querySelector("h2")?.textContent).toBe("Desk panel light");
    expect(dialog().textContent).toContain("Office · 40%");
    expect(tabs()).toContainEqual(["Brightness", "false"]);
    expect(tabs()).toContainEqual(["Readings", "true"]);
  });

  it("stays on Readings when a live device update adds another page before it", async () => {
    await open("panel/temperature");
    await act(async () =>
      view.live.publish({
        type: "device",
        id: panel.id,
        device: {
          ...panel,
          capabilities: [...panel.capabilities, motionCapability(false)],
        },
      }),
    );

    expect(tabs()).toContainEqual(["Motion", "false"]);
    expect(tabs()).toContainEqual(["Readings", "true"]);
    const selectedTab = dialog().querySelector(
      '[role="tab"][aria-selected="true"]',
    )!;
    const reachable = [
      ...dialog().querySelectorAll('[role="tabpanel"]:not([inert])'),
    ];
    expect(reachable.map((page) => page.id)).toEqual([
      selectedTab.getAttribute("aria-controls"),
    ]);
  });

  it("opens a button's Activity when no app provides its page", async () => {
    await open("panel/button", { apps: [] });

    expect(tabs()).toContainEqual(["Activity", "true"]);
  });

  it("reveals Presses below the driver's app page when opened from the button", async () => {
    const revealed: string[] = [];
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element) {
        revealed.push(this.querySelector("iframe")?.title ?? "");
      },
    });
    try {
      await open("panel/button", { apps: [driver, presses] });

      expect(tabs()).toContainEqual(["From apps", "true"]);
      expect(
        [...dialog().querySelectorAll("iframe")].map((frame) => frame.title),
      ).toEqual(["Example: Status", "Presses: Presses"]);
      expect(revealed).toContain("Presses: Presses");
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });
});

it("starts on the first page from a room even when that tile represents another capability", async () => {
  const contact = contactSensor("door", "Hallway door", "office", false);
  view.devices = [
    {
      ...contact,
      capabilities: [...contact.capabilities, motionCapability(false)],
    },
  ];
  await open("door/contact");
  expect(tabs()).toContainEqual(["Contact", "true"]);

  await open("door/contact", { openFirstPage: true });
  expect(tabs()).toContainEqual(["Motion", "true"]);
});

describe("a device with two switches", () => {
  it("gives its second switch's tile that switch's own controls and history", async () => {
    await open("relay/2");

    expect(dialog().querySelector("h2")?.textContent).toBe("Relay 2");
    expect(dialog().textContent).toContain("Office · Off");
    expect(tabs()).toEqual([
      ["Power", "true"],
      ["History", "false"],
      ["Activity", "false"],
      ["Settings", "false"],
    ]);
    await act(async () =>
      dialog()
        .querySelector<HTMLButtonElement>('button[aria-label="Relay 2"]')!
        .click(),
    );
    expect(posted()).toEqual([
      { device: "relay", capability: "2", command: { on: true } },
    ]);
  });
});
