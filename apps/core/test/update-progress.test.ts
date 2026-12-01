import type { AppInfo, AppRunUpdate, AppState } from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";

import { createAppUpdateProgress } from "../src/app-host/update-progress.js";

const first = "sanctum.zigbee";
const second = "sanctum.esphome";

const app = (id: string, state: AppState, update?: AppRunUpdate): AppInfo => ({
  id,
  name: id,
  version: "2.0.0",
  icon: null,
  pages: [],
  permissions: [],
  requests: [],
  state,
  settings: null,
  provides: { entities: [], devicePages: [], roomSections: [], widgets: [] },
  run: { since: "2026-12-01T10:00:00.000Z", update },
});

it("shares the queue order and counts an app only after its rollback finishes", async () => {
  let queue = [first, second];
  const publish = vi.fn();
  const progress = createAppUpdateProgress(() => queue, publish);
  const update = { stage: "updating", from: "1.0.0", to: "2.0.0" } as const;

  progress.see(app(second, "waiting", { ...update, queued: true }));
  await Promise.resolve();
  expect(progress.current()).toBeNull();

  progress.see(app(first, "waiting", { ...update, queued: true }));
  await Promise.resolve();
  expect(publish).toHaveBeenLastCalledWith({ apps: [first, second], done: 0 });

  queue = [second];
  progress.changed();
  progress.see(app(first, "starting", update));
  progress.see(app(first, "waiting", { stage: "goingBack", to: "1.0.0" }));
  await Promise.resolve();
  expect(progress.current()).toEqual({ apps: [first, second], done: 0 });

  progress.see(
    app(first, "running", {
      stage: "wentBack",
      from: "2.0.0",
      triesAgain: false,
    }),
  );
  await Promise.resolve();
  expect(progress.current()).toEqual({ apps: [first, second], done: 1 });
  expect(publish).toHaveBeenLastCalledWith(progress.current());

  progress.see(app(second, "running"));
  await Promise.resolve();
  expect(progress.current()).toBeNull();
  expect(publish).toHaveBeenLastCalledWith(null);
});
