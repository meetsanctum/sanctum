import { createHash } from "node:crypto";
import { z } from "zod";
import type { ServicesStateStore } from "./state.js";
import {
  chooseZigbeeCoordinator,
  scanZigbeeCoordinators,
  type ZigbeeCoordinatorChoice,
} from "./zigbee-coordinator.js";
import {
  createZigbeeCoordinatorCandidate,
  zigbeeAdapters,
  zigbeeCoordinatorSerialDefaults,
  type ZigbeeAdapter,
} from "./zigbee-coordinator-profiles.js";

export const adapterChange = z.strictObject({
  revision: z.string().length(64),
  path: z.string().min(1).max(512),
  adapter: z.enum(zigbeeAdapters),
  baudRate: z.number().int().min(1200).max(1000000).optional(),
  rtscts: z.boolean().optional(),
  replace: z.boolean(),
});
export type AdapterChange = z.infer<typeof adapterChange>;
export class AdapterConflict extends Error {}

function revision(choice?: ZigbeeCoordinatorChoice) {
  return createHash("sha256")
    .update(JSON.stringify(choice ?? null))
    .digest("hex");
}

export function adapterSettings(options: {
  store: ServicesStateStore;
  log: (message: string) => void;
  onCoordinator?: (
    path: string,
    adapter: string | undefined,
    by: "manager",
  ) => void;
  hostDevDir: string;
  running: () => boolean;
  backup: () => Promise<void>;
  changed: (choice: ZigbeeCoordinatorChoice) => void;
}) {
  const { store, hostDevDir, log } = options;
  async function zigbeeCoordinator() {
    const candidates = await scanZigbeeCoordinators(hostDevDir);
    let result = chooseZigbeeCoordinator(
      store.current().zigbeeCoordinator,
      candidates,
    );
    if ("picked" in result && result.picked) {
      // Keep the pick, so a second coordinator plugged in later changes
      // nothing. Recheck inside the write queue: a person's choice may
      // have been saved while the scan or this write was waiting.
      result = await store.update((draft) => {
        const latest = chooseZigbeeCoordinator(
          draft.zigbeeCoordinator,
          candidates,
        );
        if ("picked" in latest && latest.picked) {
          draft.zigbeeCoordinator = latest.picked;
        }
        return latest;
      });
      if ("picked" in result && result.picked) {
        log(`Using the Zigbee coordinator ${result.picked.path}`);
        options.onCoordinator?.(
          result.picked.path,
          result.picked.adapter,
          "manager",
        );
      }
    }
    return result;
  }

  async function read() {
    const candidates = await scanZigbeeCoordinators(hostDevDir);
    const choice = store.current().zigbeeCoordinator;
    const connected = choice && candidates.some((c) => c.path === choice.path);
    return {
      revision: revision(choice),
      active: !!connected && options.running(),
      chosen: choice
        ? {
            ...choice,
            label: createZigbeeCoordinatorCandidate(choice.path, null).label,
          }
        : null,
      candidates: candidates.map(({ label, path, adapter, profileId }) => {
        const serial = zigbeeCoordinatorSerialDefaults(
          path,
          adapter ?? undefined,
          profileId,
        );
        return {
          label,
          path,
          adapter,
          baudRate: serial.baudRate ?? (adapter === "deconz" ? 38400 : 115200),
          rtscts: serial.rtscts ?? false,
        };
      }),
    };
  }
  async function save(
    change: Omit<AdapterChange, "adapter"> & { adapter?: ZigbeeAdapter },
  ) {
    const current = store.current().zigbeeCoordinator;
    const check = (choice?: ZigbeeCoordinatorChoice) => {
      if (revision(choice) !== change.revision)
        throw new AdapterConflict("The selected adapter changed");
    };
    check(current);
    const replacement = !!current && current.path !== change.path;
    if (replacement !== change.replace)
      throw new AdapterConflict("Confirm the adapter change");
    const plugged = async () => {
      const candidate = (await scanZigbeeCoordinators(hostDevDir)).find(
        (c) => c.path === change.path,
      );
      if (!candidate) throw new AdapterConflict("The adapter was unplugged");
      return candidate;
    };
    const candidate = await plugged();
    if (replacement) {
      await options.backup();
      await plugged();
    }
    const { path, adapter, baudRate, rtscts } = change;
    const next = {
      path,
      adapter,
      baudRate,
      rtscts,
      profileId: candidate.profileId ?? undefined,
    };
    await store.update((draft) => {
      check(draft.zigbeeCoordinator);
      draft.zigbeeCoordinator = next;
    });
    options.changed(next);
  }
  async function choose(path: string, adapter?: ZigbeeAdapter) {
    const candidates = await scanZigbeeCoordinators(hostDevDir);
    const candidate = candidates.find((each) => each.path === path);
    if (!candidate)
      throw new AdapterConflict(
        `The Zigbee coordinator ${path} is not plugged in`,
      );
    const current = store.current().zigbeeCoordinator;
    const previous = current?.path === path ? current : null;
    await save({
      revision: revision(current),
      path,
      adapter: adapter ?? previous?.adapter ?? candidate.adapter ?? undefined,
      baudRate: previous?.baudRate,
      rtscts: previous?.rtscts,
      replace: !!current && !previous,
    });
    return { chosen: store.current().zigbeeCoordinator!, candidates };
  }
  return { read, save, choose, coordinator: zigbeeCoordinator };
}
