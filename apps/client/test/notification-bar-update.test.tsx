// @vitest-environment jsdom
import type {
  NotificationBarItem,
  NotificationBarUpdating,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  container,
  homeData,
  mockCoreJson,
  pageTitle,
  pushLive,
  refresh,
} from "./home-shell-harness";
import { hasBarItem } from "../src/notification-bar";
import type { BarPage } from "../src/notification-bar-items";
import { mediaPlayer } from "./place-pages-fixtures";

const updating = (
  step: NotificationBarUpdating["step"],
  share?: number,
): NotificationBarUpdating => ({
  kind: "updating",
  id: "update",
  step,
  ...(share === undefined ? {} : { share }),
});
const tab = () =>
  container.querySelector<HTMLButtonElement>(".notification-bar-tab");
const announce = () => container.querySelector(".home-screen > [aria-live]");
const pushItems = (items: NotificationBarItem[]) =>
  act(async () => pushLive({ type: "notificationBar", items }));

describe("updates on the notification bar", () => {
  it("shows update items on every kind of page", () => {
    const pages: BarPage[] = [
      { kind: "dashboard" },
      { kind: "room", id: "kitchen" },
      { kind: "category", id: "lights" },
      { kind: "other" },
    ];
    for (const page of pages) {
      expect(hasBarItem([updating("downloading", 0.42)], page)).toBe(true);
    }
  });

  it("follows download progress, backup, rollback and the outcome", async () => {
    homeData.bar = [updating("downloading", 0.42)];
    await refresh();
    expect(tab()?.textContent).toBe("Updating 42%");
    expect(
      container.querySelector(".home-screen")?.hasAttribute("data-bar"),
    ).toBe(true);
    expect(tab()?.getAttribute("aria-label")).toBe("Updating, 42%");
    expect(
      tab()?.querySelector<HTMLElement>('[data-slot="progress-indicator"]')
        ?.style.transform,
    ).toBe("translateX(-58%)");
    expect(announce()?.textContent).toBe("Updating, 42%");
    expect(tab()?.hasAttribute("aria-disabled")).toBe(false);
    expect(tab()?.tabIndex).toBe(0);

    await pushItems([updating("downloading", 0.57)]);
    expect(tab()?.textContent).toBe("Updating 57%");
    // Progress alone does not repeat the announcement every second.
    expect(announce()?.textContent).toBe("Updating, 42%");

    await pushItems([updating("backingUp")]);
    expect(tab()?.textContent).toBe("Updating");
    expect(tab()?.querySelector('[role="progressbar"]')).toBeNull();
    expect(tab()?.querySelector(".motion-safe\\:animate-spin")).not.toBeNull();

    await pushItems([updating("goingBack")]);
    expect(tab()?.textContent).toBe("Update didn't work Going back");
    await pushItems([updating("failed")]);
    expect(tab()?.textContent).toBe("Update didn't work");
    expect(announce()?.getAttribute("aria-live")).toBe("assertive");
    expect(announce()?.textContent).toBe("Update didn't work");

    await pushItems([updating("updated")]);
    expect(tab()?.textContent).toBe("Updated");
    expect(announce()?.textContent).toBe("Updated");
    await pushItems([]);
    expect(tab()?.hasAttribute("data-leaving")).toBe(true);
    expect(tab()?.getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps playback in front of downloads and failures in front of playback", async () => {
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City" },
      }),
    ];
    const playing: NotificationBarItem = {
      kind: "playing",
      id: "player",
      rooms: ["kitchen"],
      players: [{ device: "pod", capability: "player" }],
      playing: true,
    };
    homeData.bar = [playing, updating("downloading", 0.42)];
    await refresh();
    expect(tab()?.textContent).toContain("Midnight City");
    await pushItems([updating("failed"), playing]);
    expect(tab()?.textContent).toBe("Update didn't work");
    await pushItems([playing]);
    expect(tab()?.textContent).toContain("Midnight City");
  });

  it("opens System's Updates and acknowledges a failed update there", async () => {
    await import("../src/settings");
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    const read = mockCoreJson.getMockImplementation()!;
    mockCoreJson.mockImplementation(async (path, init) => {
      if (path === "/api/system/update")
        return {
          channel: "dev",
          update: {
            id: "failed-update",
            step: "done",
            outcome: "failed",
            finishedAt: "2026-12-05T10:00:00Z",
          },
        };
      if (path === "/api/notification-bar/seen") return undefined;
      return read(path, init);
    });
    homeData.bar = [updating("failed")];
    await refresh();
    await act(async () => {
      tab()!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(pageTitle()).toBe("System");
    expect(container.querySelector("#status-updates")?.textContent).toBe(
      "Updates",
    );
    expect(shown).toEqual([
      container.querySelector('section[aria-labelledby="status-updates"]'),
    ]);
    expect(mockCoreJson).toHaveBeenCalledWith("/api/notification-bar/seen", {
      method: "POST",
      json: { id: "update" },
    });
    // The live collection, shared by every client, clears it after acknowledgement.
    await pushItems([]);
    expect(tab()?.hasAttribute("data-leaving")).toBe(true);
  });
});
