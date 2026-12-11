// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { light } from "./settings-devices-fixtures";
import {
  admin,
  button,
  pairing,
  press,
  setDevices,
  setPairing,
  show,
  showSettings,
} from "./settings-devices-harness";
import { answerRoute } from "./settings-found-devices-support";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe.each(["Settings", "Add devices"])(
  "saving the Show as dialog in %s",
  (where) => {
    it("restores the latest saved choice on failure and retries the same choice", async () => {
      const plug = light("plug", "Kitchen Plug", {
        type: "plug",
        ownType: "plug",
        capabilities: [],
      });
      const heater: DeviceInfo = { ...plug, type: "heater", shownAs: "heater" };
      const fan: DeviceInfo = { ...plug, type: "fan", shownAs: "fan" };
      setDevices([plug]);
      setPairing({
        ...pairing,
        joined: [
          {
            driver: plug.driver,
            key: plug.id,
            stage: "ready",
            deviceId: plug.id,
            known: false,
            description: null,
            joinedAt: new Date().toISOString(),
          },
        ],
      });
      const save = vi
        .fn()
        .mockResolvedValueOnce(heater)
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(fan);
      answerRoute("/api/devices/update", save);
      if (where === "Settings") {
        await showSettings(plug.id);
        await press("Show as");
      } else {
        await show(admin, "switches");
        await act(async () => button("Add devices").click());
        await act(async () => {
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              "[role=dialog] button",
            ),
          ]
            .find((each) => each.textContent?.startsWith("Zigbee"))!
            .click();
        });
        await act(async () =>
          document
            .querySelector<HTMLButtonElement>(
              `button[aria-label="${plug.name}: show as, Plug"]`,
            )!
            .click(),
        );
      }

      vi.useFakeTimers();
      const radio = (label: string) =>
        document.querySelector<HTMLButtonElement>(
          `[role=radio][aria-label="${label}"]`,
        )!;
      const pick = async (label: string) => {
        await act(async () => radio(label).click());
        await act(async () => vi.advanceTimersByTime(400));
      };
      await pick("Heater");
      await pick("Fan");
      expect(radio("Heater").getAttribute("aria-checked")).toBe("true");
      expect(radio("Fan").getAttribute("aria-checked")).toBe("false");
      await pick("Fan");
      expect(save.mock.calls).toEqual([
        [{ id: plug.id, shownAs: "heater" }],
        [{ id: plug.id, shownAs: "fan" }],
        [{ id: plug.id, shownAs: "fan" }],
      ]);
      expect(radio("Fan").getAttribute("aria-checked")).toBe("true");
    });
  },
);
