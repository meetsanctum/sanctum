import type { RecordActivity } from "../activity/activity.js";
import type { CoreDatabase } from "../database.js";
import { createPower, type PowerAction, type PowerManager } from "./power.js";
import { createRestores } from "./restore.js";
import { createSpace, type SpaceManager } from "./space.js";
import { createStatus, type StatusManager } from "./status.js";
import { createUpdates, type UpdateManager } from "./updates.js";

import type { AdapterManager } from "./zigbee-adapter.js";

export type SystemManager = AdapterManager &
  PowerManager &
  SpaceManager &
  StatusManager &
  UpdateManager;

export function assembleSystem(
  db: CoreDatabase,
  options: {
    manager: SystemManager;
    dataDir: string;
    version: string;
    record: RecordActivity;
    signOutEveryone: (at: Date) => number;
    appIds: () => readonly string[];
    announce: (going: PowerAction) => void;
    onUpdateStarted?: () => void;
    log: (message: string) => void;
    now?: () => Date;
  },
) {
  const { manager, dataDir, version, record, log, now } = options;
  const restores = createRestores(db, {
    dataDir,
    signOutEveryone: options.signOutEveryone,
    record,
    log,
    now: now ?? (() => new Date()),
  });
  // A restore from a backup signs every device out before the core serves
  // anyone.
  restores.applyMarker();
  return {
    restores,
    zigbeeAdapter: manager.zigbeeAdapter?.bind(manager),
    updates: createUpdates({
      manager,
      version,
      record,
      onStarted: options.onUpdateStarted,
    }),
    status: createStatus({
      manager,
      dataDir,
      version,
      appIds: options.appIds,
      now,
    }),
    power: createPower({ manager, record, announce: options.announce }),
    space: createSpace({ manager, record }),
    record,
  };
}
