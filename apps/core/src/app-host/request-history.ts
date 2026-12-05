import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import type { CoreDatabase } from "../database.js";
import { requestHistory } from "./schema.js";

// Saved conversations remain readable when access shrinks. Their model
// context uses this key, so exchanges from before revocation stay excluded,
// including after a restart.
export function createRequestHistory(db: CoreDatabase) {
  const id = "assistant";
  db.insert(requestHistory)
    .values({ id, key: randomUUID() })
    .onConflictDoNothing()
    .run();
  return {
    key() {
      return db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, id))
        .get()!.key;
    },
    revoke() {
      db.update(requestHistory)
        .set({ key: randomUUID() })
        .where(eq(requestHistory.id, id))
        .run();
    },
  };
}

export type RequestHistory = ReturnType<typeof createRequestHistory>;
