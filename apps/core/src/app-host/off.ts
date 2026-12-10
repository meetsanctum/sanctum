import { eq } from "drizzle-orm";
import { durably, type CoreDatabase } from "../database.js";
import { appsOff } from "./schema.js";

// The apps someone has turned off, which stay off across restarts and new
// versions until someone turns them on.

export function createAppsOff(
  db: CoreDatabase,
  options: { now?: () => Date } = {},
) {
  const now = options.now ?? (() => new Date());
  return {
    isOff(appId: string) {
      return (
        db
          .select({ appId: appsOff.appId })
          .from(appsOff)
          .where(eq(appsOff.appId, appId))
          .get() !== undefined
      );
    },

    // Turning an app off is on the disk, so a power cut can't start it again.
    set(appId: string, off: boolean) {
      if (off) {
        durably(db, () =>
          db
            .insert(appsOff)
            .values({ appId, turnedOffAt: now() })
            .onConflictDoNothing()
            .run(),
        );
      } else {
        db.delete(appsOff).where(eq(appsOff.appId, appId)).run();
      }
    },
  };
}

export type AppsOff = ReturnType<typeof createAppsOff>;
