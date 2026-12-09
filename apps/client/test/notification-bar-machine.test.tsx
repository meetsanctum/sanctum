// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceInfo,
  NotificationBarItem,
  NotificationBarMachine,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { device, plug } from "./device-tiles-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  pushLive,
  refresh,
} from "./home-shell-harness";
import { barPageOf, isShownOn } from "../src/notification-bar-items";

// A washing machine, a dryer or a dishwasher on the notification bar: how
// long it has run, then Finished in green behind a check, on Home and its
// room's page. Pressing it opens its page, and a Finished then leaves every
// screen.

const minute = 60_000;

const meter: CapabilityInfo = {
  id: "meter",
  kind: "power",
  features: { energy: false },
  state: { power: 1900 },
  observed: { power: 1900 },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
};

function washer(measures = true): DeviceInfo {
  return {
    ...device("washer", "Washing Machine", "kitchen", [
      plug("power", true),
      ...(measures ? [meter] : []),
    ]),
    type: "washing-machine",
    shownAs: "washing-machine",
    ownType: "plug",
  };
}

const item = (
  state: NotificationBarMachine["state"],
  since: string,
  room: string | null = "kitchen",
): NotificationBarMachine => ({
  kind: "machine",
  id: "machine:washer",
  device: "washer",
  room,
  state,
  since,
});

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const tab = () =>
  container.querySelector<HTMLButtonElement>(".notification-bar-tab");
const dialog = () => container.querySelector('[role="dialog"]');
const announce = () => container.querySelector(".home-screen > [aria-live]");
const seenCalls = () =>
  mockCoreJson.mock.calls.filter(
    ([path]) => path === "/api/notification-bar/seen",
  );
const pushItems = (items: NotificationBarItem[]) =>
  act(async () => pushLive({ type: "notificationBar", items }));

describe("a machine on the notification bar", () => {
  it("says how long it has run, and opens its page", async () => {
    homeData.devices = [washer()];
    homeData.bar = [item("running", ago(42 * minute))];
    await refresh();

    expect(tab()?.textContent).toBe("Washing Machine42 min");
    expect(tab()?.getAttribute("aria-label")).toBe(
      "Washing Machine, running, 42 min",
    );

    await act(async () => tab()!.click());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Washing Machine");
    // It still runs, so it stays on every screen.
    expect(seenCalls()).toEqual([]);
  });

  it("advances its running time without live messages", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-09T10:42:00Z"));
      const since = ago(42 * minute);
      homeData.devices = [{ ...washer(), cycle: { state: "running", since } }];
      homeData.bar = [item("running", since)];
      await refresh();
      expect(tab()?.textContent).toBe("Washing Machine42 min");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(minute);
      });
      expect(tab()?.textContent).toBe("Washing Machine43 min");
      expect(tab()?.getAttribute("aria-label")).toBe(
        "Washing Machine, running, 43 min",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Running in its first minute, and hours past the first", async () => {
    homeData.devices = [washer()];
    homeData.bar = [item("running", ago(0))];
    await refresh();
    expect(tab()?.textContent).toBe("Washing MachineRunning");
    expect(tab()?.getAttribute("aria-label")).toBe("Washing Machine, running");

    await pushItems([item("running", ago(72 * minute))]);
    expect(tab()?.textContent).toBe("Washing Machine1 h 12 min");
  });

  it("says Finished behind a green check, and leaves every screen once opened", async () => {
    homeData.devices = [washer()];
    homeData.bar = [item("running", ago(42 * minute))];
    await refresh();
    expect(announce()?.textContent).toBe("Washing Machine, running, 42 min");

    await pushItems([item("finished", ago(0))]);
    expect(tab()?.textContent).toBe("Washing MachineFinished");
    expect(tab()?.querySelector(".lucide-check")).not.toBeNull();
    // A screen reader hears that it finished.
    expect(announce()?.textContent).toBe("Washing Machine, finished");

    await act(async () => tab()!.click());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Washing Machine");
    expect(seenCalls()).toEqual([
      [
        "/api/notification-bar/seen",
        { method: "POST", json: { id: "machine:washer" } },
      ],
    ]);
  });

  it("shares the bar with an update, and opens Finished from its row", async () => {
    const updating: NotificationBarItem = {
      kind: "updating",
      id: "update",
      step: "downloading",
      share: 0.42,
    };
    const finished = item("finished", ago(0));
    homeData.devices = [washer()];
    homeData.bar = [updating, finished];
    await refresh();

    expect(tab()?.textContent).toBe("Updating42%");
    expect(tab()?.querySelector(".lucide-check")).not.toBeNull();
    expect(tab()?.getAttribute("aria-label")).toBe(
      "2 things under way: Updating, 42%; Washing Machine, finished. Show them",
    );

    // In front, the machine has its words but no page arrow.
    await pushItems([finished, updating]);
    expect(tab()?.textContent).toBe("Washing MachineFinished");
    expect(tab()?.querySelector(".lucide-chevron-right")).toBeNull();

    await act(async () => tab()!.click());
    const list = container.querySelector(".notification-bar-list");
    expect(list?.hasAttribute("data-open")).toBe(true);
    const rows = [...list!.querySelectorAll("button")];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Washing MachineFinished",
      "Updating42%",
    ]);
    expect(rows[0]?.getAttribute("aria-label")).toBe(
      "Washing Machine, finished",
    );
    expect(rows[0]?.querySelector(".lucide-check")).not.toBeNull();
    expect(rows[0]?.querySelector(".lucide-chevron-right")).not.toBeNull();

    await act(async () => rows[0]!.click());
    expect(list?.hasAttribute("data-open")).toBe(false);
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Washing Machine");
    expect(seenCalls()).toEqual([
      [
        "/api/notification-bar/seen",
        { method: "POST", json: { id: "machine:washer" } },
      ],
    ]);
  });

  it("isn't there where this screen can't tell the machine's cycle", async () => {
    homeData.devices = [washer(false)];
    homeData.bar = [item("running", ago(42 * minute))];
    await refresh();
    expect(tab()).toBeNull();
  });

  it("leaves out a kind of item this screen doesn't know", async () => {
    homeData.devices = [washer()];
    homeData.bar = [
      { kind: "timer", id: "timer:pasta" } as unknown as NotificationBarItem,
      item("running", ago(42 * minute)),
    ];
    await refresh();
    expect(tab()?.textContent).toBe("Washing Machine42 min");
  });
});

describe("which pages show a machine", () => {
  const room = (id: string) =>
    barPageOf({ app: "places", page: "room", params: { id } });
  const running = item("running", ago(0));

  it("shows it on dashboards and its room's page", () => {
    expect(isShownOn(running, barPageOf(undefined))).toBe(true);
    expect(isShownOn(running, room("kitchen"))).toBe(true);
    expect(isShownOn(running, room("office"))).toBe(false);
  });

  it("keeps it off category pages, Settings and apps' pages", () => {
    expect(
      isShownOn(
        running,
        barPageOf({
          app: "places",
          page: "category",
          params: { id: "switches" },
        }),
      ),
    ).toBe(false);
    expect(
      isShownOn(
        running,
        barPageOf({ app: "sanctum.settings", page: "main", params: {} }),
      ),
    ).toBe(false);
  });

  it("shows one in no room on dashboards only", () => {
    const nowhere = item("running", ago(0), null);
    expect(isShownOn(nowhere, barPageOf(undefined))).toBe(true);
    expect(
      isShownOn(
        nowhere,
        barPageOf({ app: "places", page: "no-room", params: {} }),
      ),
    ).toBe(false);
  });
});
