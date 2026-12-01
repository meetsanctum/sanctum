import {
  picked,
  type AiOfferInfo,
  type Language,
  type Localized,
  type StaticManifest,
} from "@meetsanctum/app-sdk";
import { isDeepStrictEqual } from "node:util";

import type { CoreDatabase } from "../database.js";
import { activityAppWords, type AppWords } from "./schema.js";

// The log's entries keep an app's id and its action's, offer's or problem's,
// and are worded in each reader's language as they are shown. So the core
// keeps each app's words in every language it has, as it installs each
// version. A version's words take the place of the last one's, while an
// action, offer or problem it no longer has keeps its last words, and an
// app's words stay once it is removed, for the entries that name it. A row
// is one app's few words, and a home has only so many apps.

const own = <T>(record: Record<string, T>, id: string) =>
  Object.hasOwn(record, id) ? record[id] : undefined;

/** Carries removed apps' English names across the change to app wording. */
export function preserveRemovedAppNames(db: CoreDatabase) {
  const oldColumn = db.$client.prepare(
    "SELECT 1 FROM pragma_table_info('apps_removed') WHERE name = 'name'",
  );
  if (!oldColumn.get()) return undefined;
  const rows = db.$client
    .prepare<[], { appId: string; name: string }>(
      "SELECT app_id AS appId, name FROM apps_removed",
    )
    .all();
  if (rows.length === 0) return undefined;
  return () => {
    if (oldColumn.get()) return;
    for (const { appId, name } of rows) {
      db.insert(activityAppWords)
        .values({
          appId,
          words: { name, actions: {}, entities: {}, problems: {} },
        })
        .onConflictDoNothing()
        .run();
    }
  };
}

/** The words the log's entries need of an app, from its manifest. */
export function appWordsOf(manifest: StaticManifest): AppWords {
  return {
    name: manifest.name,
    actions: Object.fromEntries(
      manifest.actions.map((action) => [
        action.id,
        {
          title: action.title,
          ...(action.aboutDevice ? { done: action.aboutDevice.done } : {}),
        },
      ]),
    ),
    entities: Object.fromEntries(
      manifest.provides.entities.map((type) => [type.id, type.title]),
    ),
    problems: Object.fromEntries(
      Object.entries(manifest.driver?.problems ?? {}).map(([id, problem]) => [
        id,
        problem.words,
      ]),
    ),
  };
}

export function createAppWords(db: CoreDatabase) {
  let kept: Map<string, AppWords> | undefined;
  const all = () =>
    (kept ??= new Map(
      db
        .select()
        .from(activityAppWords)
        .all()
        .map((row) => [row.appId, row.words]),
    ));

  function wordsOf(appId: string, language: Language) {
    const words = all().get(appId);
    const pick = (text: Localized | undefined) =>
      text === undefined ? null : picked(text, language);
    return words && { words, pick };
  }

  return {
    /** Keeps the words of a version being installed. */
    keep(manifest: StaticManifest) {
      const before = all().get(manifest.id);
      const now = appWordsOf(manifest);
      const words: AppWords = before
        ? {
            name: now.name,
            actions: {
              ...before.actions,
              ...Object.fromEntries(
                Object.entries(now.actions).map(([id, action]) => [
                  id,
                  { ...own(before.actions, id), ...action },
                ]),
              ),
            },
            entities: { ...before.entities, ...now.entities },
            problems: { ...before.problems, ...now.problems },
          }
        : now;
      if (before && isDeepStrictEqual(before, words)) return;
      db.insert(activityAppWords)
        .values({ appId: manifest.id, words })
        .onConflictDoUpdate({ target: activityAppWords.appId, set: { words } })
        .run();
      all().set(manifest.id, words);
    },

    name(appId: string, language: Language): string | null {
      const kept = wordsOf(appId, language);
      return kept ? kept.pick(kept.words.name) : null;
    },

    /** An action's title, and what one about a device says it did. */
    action(
      appId: string,
      actionId: string,
      language: Language,
    ): { title: string; done: string | null } | null {
      const kept = wordsOf(appId, language);
      const action = kept && own(kept.words.actions, actionId);
      return action
        ? { title: kept.pick(action.title)!, done: kept.pick(action.done) }
        : null;
    },

    /** What an app offers AI agents: one of its actions or entity types. */
    offer(
      appId: string,
      id: string,
      language: Language,
      kind?: AiOfferInfo["kind"],
    ): string | null {
      const kept = wordsOf(appId, language);
      if (!kept) return null;
      const action = own(kept.words.actions, id)?.title;
      const entity = own(kept.words.entities, id);
      return kept.pick(
        kind === "action"
          ? action
          : kind === "entity"
            ? entity
            : (action ?? entity),
      );
    },

    problem(appId: string, id: string, language: Language): string | null {
      const kept = wordsOf(appId, language);
      return kept ? kept.pick(own(kept.words.problems, id)) : null;
    },
  };
}

export type KeptAppWords = ReturnType<typeof createAppWords>;
