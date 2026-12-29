import type { StorageQuery, StorageResult } from "./context.js";

// An app's calls into its database, over whatever holds the file: which
// statements an app may run, and which call a transaction belongs to.

// What an app's statements may do: read and change its own rows, in
// transactions if it likes. Its schema changes only through its migrations,
// and nothing may name another file (ATTACH, VACUUM INTO) or change the
// connection (PRAGMA).
const allowedStatements = new Set([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "REPLACE",
  "WITH",
  "VALUES",
  "BEGIN",
  "COMMIT",
  "END",
  "ROLLBACK",
  "SAVEPOINT",
  "RELEASE",
]);

// A statement's first keyword, after any comments. SQLite decides what a
// statement does from it, and it prepares exactly one statement.
function firstKeyword(sql: string) {
  const rest = sql.replace(/^(?:\s+|--[^\n]*|\/\*[\s\S]*?\*\/)*/, "");
  return /^[A-Za-z]+/.exec(rest)?.[0].toUpperCase();
}

// A statement an app may not run.
class StorageRefusal extends Error {}

/** The open database, already migrated. Each of these answers at once. */
export type DatabaseEngine = {
  run: (query: StorageQuery) => StorageResult;
  inTransaction: () => boolean;
  rollback: () => void;
  /** Puts what is committed in the file itself, on the disk. */
  checkpoint: () => void;
  close: () => void;
};

export type AppStorage = ReturnType<typeof createAppStorage>;

export function createAppStorage(engine: DatabaseEngine, appId: string) {
  // A transaction belongs to the call that began it. Drizzle runs one as
  // separate statements across an async boundary, so another call's
  // statements wait until it ends rather than running inside it.
  type Call = { ended: boolean };
  let owner: Call | undefined;
  let closed = false;
  const waiting: (() => void)[] = [];

  function release() {
    owner = undefined;
    for (const wake of waiting.splice(0)) {
      wake();
    }
  }

  function run(query: StorageQuery): StorageResult {
    const keyword = firstKeyword(query.sql);
    if (!keyword || !allowedStatements.has(keyword)) {
      throw new StorageRefusal(
        `${appId} may not run ${keyword ?? "this"} statements on its database`,
      );
    }
    return engine.run(query);
  }

  return {
    // The storage side of one action call. `end` rolls back a transaction
    // the call left open, such as when it timed out.
    call() {
      const call: Call = { ended: false };
      return {
        async query(query: StorageQuery): Promise<StorageResult> {
          while (owner && owner !== call && !closed && !call.ended) {
            await new Promise<void>((resolve) => waiting.push(resolve));
          }
          if (closed || call.ended) {
            throw new Error(`This call to ${appId} has ended`);
          }
          try {
            return run(query);
          } finally {
            if (engine.inTransaction()) {
              owner = call;
            } else if (owner === call) {
              release();
            }
          }
        },
        // Whether the call is over, so nothing it does changes anything.
        get ended() {
          return call.ended || closed;
        },
        end() {
          call.ended = true;
          if (owner === call) {
            if (engine.inTransaction()) {
              engine.rollback();
            }
            release();
          }
        },
      };
    },

    // What it has committed so far is on the disk, in the file itself. SQLite as
    // it's set up here can lose its last commits in a power cut until then. A call
    // that's part way through a transaction finishes first.
    async sync() {
      while (owner && !closed) {
        await new Promise<void>((resolve) => waiting.push(resolve));
      }
      if (closed) throw new Error(`${appId}'s database has closed`);
      engine.checkpoint();
    },

    close() {
      closed = true;
      release();
      engine.close();
    },
  };
}
