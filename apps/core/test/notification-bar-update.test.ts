import type { DeviceInfo, NotificationBarItem } from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNotificationBar } from "../src/notification-bar/notification-bar.js";
import type { UpdateReport } from "../src/notification-bar/update-item.js";

// Sanctum's update on the notification bar: while it downloads and backs up,
// as the version before returns, once it worked and once it didn't, asked
// of the manager while one runs.

type App = ReturnType<
  Parameters<typeof createNotificationBar>[0]["apps"]["runStates"]
>[number];
type Update = NonNullable<UpdateReport["update"]>;

const update = (changes: Partial<Update> = {}): Update => ({
  id: "a1b2c3d4",
  step: "download",
  outcome: null,
  finishedAt: null,
  ...changes,
});

const playing = {
  id: "box",
  name: "Box",
  driver: "sanctum.example",
  roomId: "living",
  availability: "online",
  capabilities: [
    {
      id: "media",
      kind: "media",
      observed: { activity: "playing" },
      state: { activity: "playing" },
    },
  ],
} as unknown as DeviceInfo;

function home(
  options: {
    report?: UpdateReport;
    apps?: App[];
    devices?: DeviceInfo[];
    installed?: Promise<void>;
  } = {},
) {
  let report: UpdateReport | Error = options.report ?? {
    update: null,
    download: null,
  };
  let apps = options.apps ?? [];
  const sent: NotificationBarItem[][] = [];
  const status = vi.fn(async () => {
    if (report instanceof Error) throw report;
    return report;
  });
  const bar = createNotificationBar({
    devices: { list: () => options.devices ?? [] },
    apps: {
      runStates: () => apps,
      whenInstalled: () => options.installed ?? Promise.resolve(),
    },
    update: { status },
    publish: (items) => sent.push(items),
    now: () => new Date(),
  });
  return {
    bar,
    sent,
    status,
    report(next: UpdateReport | Error) {
      report = next;
    },
    apps(next: App[]) {
      apps = next;
      bar.appChanged();
    },
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const updating = (items: readonly NotificationBarItem[]) =>
  items.filter(({ kind }) => kind === "updating");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-05T10:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Sanctum updating", () => {
  it("follows a download someone starts, then the backup, asking while it runs", async () => {
    const { bar, status, report } = home();
    await bar.start();
    await settle();
    expect(bar.items()).toEqual([]);
    expect(status).toHaveBeenCalledTimes(1);

    // Nothing runs, so it doesn't ask again on its own.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(status).toHaveBeenCalledTimes(1);

    report({ update: update(), download: 0.123 });
    bar.updateStarted();
    await settle();
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "downloading", share: 0.12 },
    ]);

    report({ update: update(), download: 0.42 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "downloading", share: 0.42 },
    ]);

    report({ update: update({ step: "backup" }), download: null });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "backingUp" },
    ]);
  });

  it("leaves a download or backup behind what plays", async () => {
    const { bar } = home({
      report: { update: update(), download: 0.5 },
      devices: [playing],
    });
    await bar.start();
    await settle();
    expect(bar.items().map(({ kind }) => kind)).toEqual([
      "playing",
      "updating",
    ]);
  });

  it("retries an accepted update's first report after prolonged idle time", async () => {
    const { bar, status, report } = home();
    await bar.start();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(status).toHaveBeenCalledTimes(1);

    report(new Error("manager_unavailable"));
    bar.updateStarted();
    await settle();
    expect(status).toHaveBeenCalledTimes(2);

    report({ update: update(), download: 0.42 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(status).toHaveBeenCalledTimes(3);
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "downloading", share: 0.42 },
    ]);

    report({ update: update({ step: "backup" }), download: null });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "backingUp" },
    ]);
    bar.close();
  });

  it("shows nothing while the core restarts, checks and the manager finishes", async () => {
    for (const step of ["restart", "check", "finish"] as const) {
      const { bar } = home({
        report: { update: update({ step }), download: null },
      });
      await bar.start();
      await settle();
      expect(updating(bar.items())).toEqual([]);
      bar.close();
    }
  });

  it("says it's done once every app has started after the new version's start", async () => {
    let installed!: () => void;
    const { bar, report, apps } = home({
      // The new core starts while the manager finishes the update.
      report: { update: update({ step: "finish" }), download: null },
      apps: [{ state: "waiting", waitingCode: "updateTurn" }],
      installed: new Promise((resolve) => (installed = resolve)),
    });
    void bar.start();
    await settle();

    report({
      update: update({
        step: "done",
        outcome: "updated",
        finishedAt: "2026-12-05T10:00:01Z",
      }),
      download: null,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    installed();
    await settle();
    expect(bar.items()).toEqual([
      { kind: "starting", id: "starting", started: 0, total: 1 },
    ]);

    apps([{ state: "running" }]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(bar.items()).toEqual([
      { kind: "updating", id: "update", step: "updated" },
    ]);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(bar.items()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar.items()).toEqual([]);
  });

  it.each(["2026-12-05T09:58:00Z", "2026-12-05T09:59:59Z"])(
    "says an update finished at %s is done after the apps start, from its first report",
    async (finishedAt) => {
      const { bar, apps } = home({
        report: {
          update: update({ step: "done", outcome: "updated", finishedAt }),
          download: null,
        },
        apps: [{ state: "starting" }],
      });
      await bar.start();
      await settle();
      expect(updating(bar.items())).toEqual([]);

      apps([{ state: "running" }]);
      await vi.advanceTimersByTimeAsync(4_000);
      expect(bar.items()).toEqual([
        { kind: "updating", id: "update", step: "updated" },
      ]);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(bar.items()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(bar.items()).toEqual([]);
      bar.close();
    },
  );

  it("doesn't say an update is done that finished long before the core started", async () => {
    const { bar } = home({
      report: {
        update: update({
          step: "done",
          outcome: "updated",
          finishedAt: "2026-12-05T09:57:59Z",
        }),
        download: null,
      },
    });
    await bar.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bar.items()).toEqual([]);
  });

  it("says it goes back, then that it didn't work until someone opens Updates", async () => {
    const { bar, report, sent } = home({
      report: { update: update({ step: "rollback" }), download: null },
    });
    await bar.start();
    await settle();
    expect(updating(bar.items())).toEqual([
      { kind: "updating", id: "update", step: "goingBack" },
    ]);

    report({
      update: update({
        step: "done",
        outcome: "rolled-back",
        finishedAt: "2026-12-05T10:00:05Z",
      }),
      download: null,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    // A failure matters more than what plays, and it doesn't leave on a timer.
    expect(updating(bar.items())).toEqual([
      { kind: "updating", id: "update", step: "failed" },
    ]);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(updating(bar.items())).toHaveLength(1);

    const before = sent.length;
    expect(bar.seen("update")).toBe(true);
    await settle();
    expect(updating(bar.items())).toEqual([]);
    expect(sent).toHaveLength(before + 1);
    expect(bar.seen("starting")).toBe(false);
  });

  it("shows a failure that ended just before the core started, and no older one", async () => {
    const failed = (finishedAt: string): UpdateReport => ({
      update: update({ step: "done", outcome: "failed", finishedAt }),
      download: null,
    });
    const recent = home({ report: failed("2026-12-05T09:58:30Z") });
    await recent.bar.start();
    await settle();
    expect(recent.bar.items()).toEqual([
      { kind: "updating", id: "update", step: "failed" },
    ]);

    const old = home({ report: failed("2026-12-05T09:50:00Z") });
    await old.bar.start();
    await settle();
    expect(old.bar.items()).toEqual([]);
  });

  it("puts a failed update in front of what plays", async () => {
    const { bar } = home({
      report: {
        update: update({
          step: "done",
          outcome: "failed",
          finishedAt: "2026-12-05T10:00:00Z",
        }),
        download: null,
      },
      devices: [playing],
    });
    await bar.start();
    await settle();
    expect(bar.items().map(({ kind }) => kind)).toEqual([
      "updating",
      "playing",
    ]);
  });

  it("asks again while the manager doesn't answer, and stops once closed", async () => {
    const { bar, status, report } = home();
    report(new Error("manager_unavailable"));
    await bar.start();
    await settle();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(status).toHaveBeenCalledTimes(2);

    report({ update: update(), download: 0.1 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(bar.items()).toHaveLength(1);
    const calls = status.mock.calls.length;
    bar.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(status).toHaveBeenCalledTimes(calls);
  });

  it("stops asking a while after the start when the manager never answers", async () => {
    const { bar, status, report } = home();
    report(new Error("manager_unavailable"));
    await bar.start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const calls = status.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(status).toHaveBeenCalledTimes(calls);
    expect(calls).toBeLessThanOrEqual(26);
  });
});
