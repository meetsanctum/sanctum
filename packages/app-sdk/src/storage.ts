import Database from "better-sqlite3";
import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import type { StorageQuery, StorageResult } from "./context.js";
import { createAppStorage } from "./storage-calls.js";

// Each app's own SQLite file, opened and migrated by its runner in its
// container.
// App code reaches it only through `query`, Drizzle's sqlite-proxy calls,
// which storage-calls.ts checks. Isolation is by file: the connection opens
// nothing else, so an app sees neither the core's database nor another app's
// tables.

export class NewerDatabaseError extends Error {}

// A database carrying migrations this build does not have was written by a
// newer build, such as after pushing an older one to a dev host: this code
// would not know its tables. An update that brings one up fails its health
// check and rolls back. Otherwise this counts the migrations it has.
function countKnownMigrations(
  sqlite: Database.Database,
  known: MigrationMeta[],
  name: string,
) {
  const table = sqlite
    .prepare(
      "select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'",
    )
    .get();
  if (!table) {
    return 0;
  }
  const applied = sqlite
    .prepare<[], { hash: string; createdAt: number | bigint | string }>(
      "select hash, created_at as createdAt from __drizzle_migrations order by created_at",
    )
    .all();
  // The applied history must be an exact prefix of this build's migrations.
  // Timestamps alone miss changed SQL, and membership alone misses gaps that
  // Drizzle skips because it only applies migrations after the latest timestamp.
  const isKnownHistory = applied.every((row, index) => {
    const migration = known[index];
    return (
      migration?.folderMillis === Number(row.createdAt) &&
      migration.hash === row.hash
    );
  });
  if (!isKnownHistory) {
    throw new NewerDatabaseError(
      `${name} migration history does not match this build; it was written by a newer or different build`,
    );
  }
  return applied.length;
}

// Applies the migrations this build has and the database lacks, all in one
// transaction, recording them in the same table as Drizzle's migrator does.
// `name` begins its errors, such as "The core's database".
export function migrateDatabase(
  sqlite: Database.Database,
  folder: string,
  name: string,
) {
  // Foreign keys can only be switched off between transactions.
  if (sqlite.inTransaction) {
    throw new Error(`${name} can't be migrated inside a transaction`);
  }
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  // drizzle-kit rebuilds a table by dropping it. With foreign keys on, that
  // deletes every row referring to it through ON DELETE CASCADE.
  const foreignKeys = sqlite.pragma("foreign_keys", { simple: true });
  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite
      .transaction(() => {
        const applied = countKnownMigrations(sqlite, migrations, name);
        const pending = migrations.slice(applied);
        if (pending.length === 0) return;
        const brokenKey = sqlite.prepare<[], { table: string }>(
          "PRAGMA foreign_key_check",
        );
        // A key broken before these migrations isn't theirs to answer for.
        const before = brokenKey.get();
        if (before) {
          throw new Error(
            `${name} already has a broken foreign key in ${before.table}`,
          );
        }
        sqlite.exec(`
          CREATE TABLE IF NOT EXISTS __drizzle_migrations (
            id SERIAL PRIMARY KEY,
            hash text NOT NULL,
            created_at numeric
          )
        `);
        const record = sqlite.prepare(
          "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
        );
        for (const migration of pending) {
          for (const statement of migration.sql) {
            sqlite.prepare(statement).run();
          }
          record.run(migration.hash, migration.folderMillis);
        }
        // With foreign keys off, nothing else notices a migration leaving
        // rows that refer to nothing.
        const after = brokenKey.get();
        if (after) {
          throw new Error(
            `${name} has a broken foreign key in ${after.table} after its migrations`,
          );
        }
      })
      .immediate();
  } finally {
    sqlite.pragma(`foreign_keys = ${foreignKeys ? "ON" : "OFF"}`);
  }
}

export type { AppStorage } from "./storage-calls.js";

// Opens the app's file, creating it on first use, and applies the app's
// migrations from its package.
export function openAppStorage(
  file: string,
  options: { appId: string; migrationsFolder?: string },
) {
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  try {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    if (options.migrationsFolder) {
      migrateDatabase(
        sqlite,
        options.migrationsFolder,
        `${options.appId}'s database`,
      );
    }
  } catch (error) {
    sqlite.close();
    throw error;
  }

  return createAppStorage(
    {
      run({ sql, params, method }: StorageQuery): StorageResult {
        const statement = sqlite.prepare(sql);
        if (method === "run" || !statement.reader) {
          statement.run(params);
          return { rows: [] };
        }
        statement.raw(true);
        return method === "get"
          ? { rows: statement.get(params) as unknown[] | undefined }
          : { rows: statement.all(params) };
      },
      inTransaction: () => sqlite.inTransaction,
      rollback: () => void sqlite.exec("ROLLBACK"),
      checkpoint() {
        const [result] = sqlite.pragma("wal_checkpoint(TRUNCATE)") as {
          busy: number;
        }[];
        if (result?.busy) {
          throw new Error(`${options.appId}'s database is busy`);
        }
      },
      close: () => void sqlite.close(),
    },
    options.appId,
  );
}
