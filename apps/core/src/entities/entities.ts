import {
  compare,
  picked,
  type EntityInfo,
  type Language,
  type Localized,
} from "@meetsanctum/app-sdk";
import { and, eq, isNotNull, notInArray, sql, type SQL } from "drizzle-orm";

import type { DeclaredEntityType } from "../app-host/contract.js";
import type { CoreDatabase } from "../database.js";
import { entities } from "./schema.js";

const compareNames = compare("en");

// The Entities module: the latest state of everything installed apps bring
// to the home, by app and key. The app host checks each publication against
// the app's declared types before it gets here; every client and app reads
// them, by app or type. An entity's name is in the home's language, as the
// home's own names are: where its app gave it in several, the core keeps
// them all and names it again when the home's language changes.

type Row = typeof entities.$inferSelect;

// One entity changed: published, changed or gone.
export type EntityChange = {
  app: string;
  key: string;
  before: EntityInfo | null;
  after: EntityInfo | null;
};

const kept = (row: Row): EntityInfo => ({
  app: row.appId,
  key: row.key,
  type: row.type,
  name: row.name,
  state: row.state,
  updatedAt: row.updatedAt.toISOString(),
});

export function createEntities(
  db: CoreDatabase,
  options: {
    // Called after a change has committed, so live clients can follow.
    onChange?: (change: EntityChange) => void;
    now?: () => Date;
    // The home's language, which names are picked in.
    language?: () => Language;
  } = {},
) {
  const now = options.now ?? (() => new Date());
  const language = options.language ?? (() => "en");

  // What every publication and every reader asks, each compiled once: an
  // app publishes as often as it checks, and each publication reads the
  // entity before and after it. A list is by app, by type, by both or by
  // neither, so each of the four is a statement of its own.
  const ofApp = eq(entities.appId, sql.placeholder("app"));
  const ofType = eq(entities.type, sql.placeholder("type"));
  const byKey = db
    .select()
    .from(entities)
    .where(and(ofApp, eq(entities.key, sql.placeholder("key"))))
    .prepare();
  const listed = {
    all: db.select().from(entities).prepare(),
    byApp: db.select().from(entities).where(ofApp).prepare(),
    byType: db.select().from(entities).where(ofType).prepare(),
    byAppAndType: db
      .select()
      .from(entities)
      .where(and(ofApp, ofType))
      .prepare(),
  };

  // The rows that match, by app or type.
  function rowsOf(filter: { app?: string; type?: string } = {}) {
    const { app, type } = filter;
    return app === undefined
      ? type === undefined
        ? listed.all.all()
        : listed.byType.all({ type })
      : type === undefined
        ? listed.byApp.all({ app })
        : listed.byAppAndType.all({ app, type });
  }

  // Writes what changed of one, and tells live clients.
  function write(
    appId: string,
    key: string,
    before: EntityInfo | null,
    values: Omit<Row, "appId" | "key">,
  ) {
    db.insert(entities)
      .values({ appId, key, ...values })
      .onConflictDoUpdate({
        target: [entities.appId, entities.key],
        set: values,
      })
      .run();
    options.onChange?.({ app: appId, key, before, after: get(appId, key) });
  }

  function get(appId: string, key: string) {
    const row = byKey.get({ app: appId, key });
    return row ? kept(row) : null;
  }

  // Removes the rows that match, telling live clients of each.
  function removeWhere(where: SQL | undefined) {
    const gone = db.delete(entities).where(where).returning().all();
    for (const row of gone) {
      options.onChange?.({
        app: row.appId,
        key: row.key,
        before: kept(row),
        after: null,
      });
    }
  }

  // Keeps the latest state of one of an app's entities. An unchanged
  // publication changes nothing, so apps may publish as often as they
  // check.
  function publish(
    appId: string,
    entity: { type: string; key: string; name: Localized; state: unknown },
  ) {
    const row = byKey.get({ app: appId, key: entity.key });
    const names = typeof entity.name === "string" ? null : entity.name;
    const name = picked(entity.name, language());
    if (
      row &&
      row.type === entity.type &&
      row.name === name &&
      JSON.stringify(row.names) === JSON.stringify(names) &&
      JSON.stringify(row.state) === JSON.stringify(entity.state)
    ) {
      return;
    }
    write(appId, entity.key, row ? kept(row) : null, {
      type: entity.type,
      name,
      names,
      state: entity.state,
      updatedAt: now(),
    });
  }

  // Commit the translated names together, keeping each entity's state and
  // timestamp. Only callers refreshing live views need the changes.
  function rename(notify?: (change: EntityChange) => void) {
    const selected = language();
    const changes = db
      .select()
      .from(entities)
      .where(isNotNull(entities.names))
      .all()
      .flatMap((row) => {
        const name = picked(row.names ?? row.name, selected);
        return name === row.name ? [] : [{ row, name }];
      });
    if (changes.length === 0) return;
    db.transaction(() => {
      for (const { row, name } of changes) {
        db.update(entities)
          .set({ name })
          .where(and(eq(entities.appId, row.appId), eq(entities.key, row.key)))
          .run();
      }
    });
    if (!notify) return;
    for (const { row, name } of changes) {
      const before = kept(row);
      notify({
        app: row.appId,
        key: row.key,
        before,
        after: { ...before, name },
      });
    }
  }

  function remove(appId: string, key: string) {
    removeWhere(and(eq(entities.appId, appId), eq(entities.key, key)));
  }

  // By app or type, in a stable order.
  function list(filter: { app?: string; type?: string } = {}) {
    return rowsOf(filter)
      .map(kept)
      .sort(
        (a, b) =>
          a.app.localeCompare(b.app) ||
          compareNames(a.name, b.name) ||
          a.key.localeCompare(b.key),
      );
  }

  return {
    get,
    publish,
    rename,
    remove,
    list,

    // An installed app's kept entities, checked again against the types of
    // the version installed now, before anyone reads them: an entity of a
    // type it no longer declares, or that no longer fits its type, goes.
    // The app may not publish again soon, as while its service is offline. A
    // broken schema says nothing of an entity, so that one stays.
    reconcileTypes(appId: string, types: Iterable<DeclaredEntityType>) {
      const declared = new Map([...types].map((type) => [type.id, type]));
      for (const row of rowsOf({ app: appId })) {
        const type = declared.get(row.type);
        const state = type?.state(row.state);
        if (!type || (state && !state.success && !state.broken)) {
          remove(appId, row.key);
        } else if (state?.success) {
          publish(appId, {
            type: row.type,
            key: row.key,
            name: row.names ?? row.name,
            state: state.data,
          });
        }
      }
    },

    /**
     * Removes an app's entities but those it claimed, for an update's commit.
     * This runs inside its transaction, so what it answers tells live clients, once
     * that has committed.
     */
    sweep(appId: string, claimed: ReadonlySet<string>) {
      const gone = db
        .delete(entities)
        .where(
          and(
            eq(entities.appId, appId),
            claimed.size ? notInArray(entities.key, [...claimed]) : undefined,
          ),
        )
        .returning()
        .all();
      return () => {
        for (const row of gone) {
          options.onChange?.({
            app: row.appId,
            key: row.key,
            before: kept(row),
            after: null,
          });
        }
      };
    },

    // Entities go with their app.
    removeApp(appId: string) {
      removeWhere(eq(entities.appId, appId));
    },

    // The core starts with these apps: the entities of any other go.
    keepApps(appIds: readonly string[]) {
      removeWhere(
        appIds.length ? notInArray(entities.appId, [...appIds]) : undefined,
      );
    },
  };
}

export type Entities = ReturnType<typeof createEntities>;
