// @vitest-environment jsdom
import type { AppInfo, DeviceInfo, FirmwareInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeAll, describe, expect, it } from "vitest";

import { light, zigbee } from "./settings-devices-fixtures";
import {
  container,
  homeData,
  openFromOverview,
  pageTitle,
  pushLive,
  refresh,
} from "./home-shell-harness";

beforeAll(() => import("../src/settings"));

const driver = {
  ...zigbee,
  id: "sanctum.example",
  name: "Example Devices",
  pages: [],
  requests: [],
};

function firmware(extra: Partial<FirmwareInfo> = {}): FirmwareInfo {
  return {
    version: "1.0",
    updatable: true,
    sleeps: false,
    state: "current",
    progress: null,
    remainingSeconds: null,
    problem: null,
    checkedAt: null,
    startedAt: null,
    endedAt: null,
    ...extra,
  };
}

const devices = [
  light("healthy", "Healthy Light"),
  light("offline", "Offline Light", { availability: "offline" }),
  light("low", "Low Battery Light", { battery: 5 }),
  light("quiet", "Quiet Light", {
    battery: 60,
    availability: "unknown",
    lastSeenAt: "2020-01-01T00:00:00Z",
  }),
  light("update", "Available Light", {
    firmware: firmware({ state: "available" }),
  }),
  light("failed", "Failed Light", { firmware: firmware({ state: "failed" }) }),
  light("battery", "Charged Light", { batteryLow: false }),
  light("sleeping", "Sleeping Light", { firmware: firmware({ sleeps: true }) }),
  light("version", "Version Light", { firmware: firmware() }),
].map((device) => ({ ...device, driver: driver.id, roomId: "kitchen" }));

const other = devices.map((device) => ({
  ...device,
  id: "other-" + device.id,
  name: "Unrelated " + device.id,
  driver: zigbee.id,
}));

async function openNotice(
  notice: string,
  app: AppInfo = driver,
  listed: DeviceInfo[] = devices,
) {
  homeData.installed = [app];
  homeData.manifests.set(driver.id, { driver: { hooks: [] } });
  homeData.devices = [...listed, ...other];
  await refresh();
  await openFromOverview(driver.name);
  const button = [
    ...container.querySelectorAll<HTMLButtonElement>("main button"),
  ].find((button) => button.textContent?.startsWith(notice));
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

describe("device lists opened from driver notices", () => {
  it.each(["off", "updating", "just started"])(
    "keeps independent attention reasons while the driver is %s",
    async (state) => {
      const since = new Date().toISOString();
      const app: AppInfo =
        state === "off"
          ? { ...driver, state: "off" }
          : state === "updating"
            ? {
                ...driver,
                state: "waiting",
                run: {
                  since,
                  update: { stage: "updating", from: "0.2.0", to: "0.3.0" },
                },
              }
            : { ...driver, run: { since } };
      const listed = [
        ...devices,
        light("roomless", "No Room Light", { driver: driver.id }),
        light("problem", "Broken Light", {
          driver: driver.id,
          roomId: "kitchen",
          availability: "offline",
          problem: { id: "broken", words: "Needs repair", repair: null },
        }),
      ];
      await openNotice("4 need attention", app, listed);
      const text = container.querySelector("main")!.textContent;
      for (const name of [
        "Low Battery Light",
        "Quiet Light",
        "No Room Light",
        "Broken Light",
      ])
        expect(text).toContain(name);
      expect(text).not.toContain("Offline Light");
      expect(text).not.toContain("Healthy Light");
      for (const device of other) expect(text).not.toContain(device.name);
    },
  );

  it.each([
    {
      notice: "3 need attention",
      title: "Needs Attention",
      matching: ["offline", "low", "quiet"],
    },
    {
      notice: "Firmware updates",
      title: "Firmware Updates",
      matching: ["update", "failed"],
    },
    {
      notice: "4 battery-powered devices",
      title: "Batteries",
      matching: ["low", "quiet", "battery", "sleeping"],
    },
    {
      notice: "Firmware1 version",
      title: "Firmware",
      matching: ["update", "failed", "sleeping", "version"],
    },
  ])(
    "shows only matching devices for $title",
    async ({ notice, title, matching }) => {
      await openNotice(notice);
      expect(pageTitle()).toBe(`${driver.name} · ${title}`);
      const text = container.querySelector("main")!.textContent;
      for (const device of devices) {
        if (matching.includes(device.id)) expect(text).toContain(device.name);
        else expect(text).not.toContain(device.name);
      }
      for (const device of other) expect(text).not.toContain(device.name);
    },
  );

  it("removes repaired devices from an open attention list after live updates", async () => {
    await openNotice("3 need attention");
    for (const id of ["offline", "low", "quiet"]) {
      const device = devices.find((device) => device.id === id)!;
      expect(container.querySelector("main")!.textContent).toContain(
        device.name,
      );
      await act(async () =>
        pushLive({
          type: "device",
          id,
          device: { ...device, availability: "online", battery: 60 },
        }),
      );
      expect(container.querySelector("main")!.textContent).not.toContain(
        device.name,
      );
    }
    expect(container.querySelector("main")!.textContent).toContain(
      "No devices yet.",
    );
  });
});
