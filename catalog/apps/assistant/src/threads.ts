import {
  ActionError,
  type AiToolAnswer,
  type AssistantRequest,
  type ModelPlace,
  type ModelSourceShown,
  type RequestReply,
} from "@meetsanctum/app-sdk";
import {
  and,
  count,
  desc,
  eq,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";

import {
  createExchange,
  exchangeLimits,
  latestFitting,
  type EarlierExchange,
} from "./exchanges.js";
import type { Keeping } from "./keeping.js";
import { exchanges, threads } from "./schema.js";

// The household's conversations, kept in the Assistant's own database and
// so in backups. Each request is an exchange of the thread the core gave
// it, recorded as it happens; the next request gets the latest that fit.
// Threads move to Archived once nobody has asked in them for a while, and
// are deleted from there later, as the settings say. A smart speaker's
// thread goes straight into Archived, so the list isn't filled with switch
// commands and misheard words; going on in an archived thread on a screen
// brings it back.

/** How many threads, or exchanges, one read gives. */
export const pageSize = 50;

/** How long a newer request waits for the exchange it takes over to end. */
export const settleWithinMs = 2_000;

const dayMs = 24 * 60 * 60_000;

/** Where the home's model is, for an exchange: in the home without one. */
export const placeOf = (source: ModelSourceShown | null): ModelPlace =>
  source?.inHome === false ? "cloud" : "local";

const titleLength = 120;

/** A thread as a list shows it. */
export type ThreadShown = {
  id: string;
  title: string;
  from: "speaker" | "client";
  /** When it began and when it was last asked in, as ISO 8601 times. */
  startedAt: string;
  lastAt: string;
  archived: boolean;
  /**
   * The model source it chose in place of the one in use, by the core's id
   * for it, or null.
   */
  source: string | null;
};

/** An exchange as a conversation shows it. */
export type ExchangeShown = {
  id: number;
  asked: string;
  at: string;
  how: "spoken" | "typed";
  /** The speaker's or screen's name. */
  from: string;
  answeredIn: ModelPlace;
  /** The model asked, by name, or null for the Assistant's own commands. */
  model: string | null;
  reply: RequestReply | null;
  cutOff: boolean;
};

type ThreadRow = typeof threads.$inferSelect;
type ExchangeRow = typeof exchanges.$inferSelect;

const iso = (ms: number) => new Date(ms).toISOString();

const threadShown = (row: ThreadRow): ThreadShown => ({
  id: row.id,
  title: row.title,
  from: row.from,
  startedAt: iso(row.startedAt),
  lastAt: iso(row.lastAt),
  archived: row.archivedAt !== null,
  source: row.source,
});

const exchangeShown = (row: ExchangeRow): ExchangeShown => ({
  id: row.id,
  asked: row.asked,
  at: iso(row.at),
  how: row.how,
  from: row.fromName,
  answeredIn: row.answeredIn,
  model: row.model,
  reply: row.reply,
  cutOff: row.cutOff,
});

const earlierOf = (row: ExchangeRow): EarlierExchange => ({
  asked: row.asked,
  at: iso(row.at),
  tools: row.tools,
  reply: row.reply?.text ?? null,
  cutOff: row.cutOff,
  answeredIn: row.answeredIn,
});

// A list's place to go on from: the last thread it gave, by when it was
// last asked in and its id.
export const cursorPattern = /^\d{1,16}\.[0-9a-f-]{36}$/;
const cursorOf = (row: ThreadRow) => `${row.lastAt}.${row.id}`;
function parseCursor(cursor: string) {
  const [at = "", id = ""] = cursor.split(".");
  return { lastAt: Number(at), id };
}

export function createThreads(
  db: SqliteRemoteDatabase,
  options: { now?: () => number } = {},
) {
  const now = options.now ?? Date.now;
  // The exchange under way in each thread, until it's written down.
  const underWay = new Map<string, Promise<void>>();

  async function threadRow(id: string) {
    const [row] = await db.select().from(threads).where(eq(threads.id, id));
    if (!row) throw new ActionError("not_found");
    return row;
  }

  return {
    /**
     * Starts a request's exchange in its thread, after the one it takes
     * over, and gives the exchanges before it that the model may get: a
     * model online only those answered online.
     */
    async begin(request: AssistantRequest, source: ModelSourceShown | null) {
      const { thread } = request;
      const previous = underWay.get(thread);
      if (previous) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          previous,
          new Promise<void>((done) => {
            timer = setTimeout(done, settleWithinMs);
          }),
        ]);
        clearTimeout(timer);
      }
      let finish!: () => void;
      const ended = new Promise<void>((done) => (finish = done));
      underWay.set(thread, ended);

      try {
        const modelPlace = placeOf(source);
        const at = now();
        const rows = await db
          .select()
          .from(exchanges)
          .where(
            and(
              eq(exchanges.threadId, thread),
              request.historyKey
                ? eq(exchanges.historyKey, request.historyKey)
                : sql`false`,
              modelPlace === "cloud"
                ? eq(exchanges.answeredIn, "cloud")
                : undefined,
            ),
          )
          .orderBy(desc(exchanges.id))
          .limit(exchangeLimits.exchanges);
        const earlier = latestFitting(rows.map(earlierOf));

        const fromSpeaker = request.from.kind === "speaker";
        await db
          .insert(threads)
          .values({
            id: thread,
            title: request.text.trim().slice(0, titleLength),
            from: request.from.kind,
            startedAt: at,
            lastAt: at,
            archivedAt: fromSpeaker ? at : null,
            source: request.source ?? null,
          })
          .onConflictDoUpdate({
            target: threads.id,
            set: {
              lastAt: at,
              source: request.source ?? null,
              // A screen going on in an archived thread brings it back.
              ...(fromSpeaker ? {} : { archivedAt: null }),
            },
          });
        const recorded = createExchange({
          asked: request.text,
          at: iso(at),
          reply: null,
          cutOff: false,
          answeredIn: "local",
        });
        const [row] = await db
          .insert(exchanges)
          .values({
            threadId: thread,
            historyKey: request.historyKey ?? null,
            asked: request.text,
            at,
            how: request.how,
            fromName: request.from.name,
            answeredIn: "local",
          })
          .returning({ id: exchanges.id });
        const id = row!.id;

        // Each change is written down in turn, the last one last.
        let writing = Promise.resolve();
        let reply: RequestReply | null = null;
        let repliedAt: number | null = null;
        let model: string | null = null;
        const write = () => {
          const { tools, cutOff, answeredIn } = recorded.exchange;
          const values = {
            tools: [...tools],
            cutOff,
            reply,
            repliedAt,
            model,
            answeredIn,
          };
          writing = writing
            // A later snapshot can save changes an earlier write missed.
            .catch(() => undefined)
            .then(async () => {
              await db
                .update(exchanges)
                .set(values)
                .where(eq(exchanges.id, id));
            });
          // Changes are queued without waiting; end() reports a failed save.
          void writing.catch(() => undefined);
          return writing;
        };

        return {
          earlier,
          get answeredIn() {
            return recorded.exchange.answeredIn;
          },
          /** Keeps a tool call; its answer goes in as it returns. */
          tool(name: string, input: Record<string, unknown>) {
            const answered = recorded.tool(name, input);
            void write();
            return (answer: AiToolAnswer | null) => {
              answered(answer);
              void write();
            };
          },
          /** The model was asked, by its name. */
          asked(name: string) {
            if (model === name) return;
            model = name;
            recorded.exchange.answeredIn = modelPlace;
            void write();
          },
          reply(given: RequestReply) {
            reply = given;
            repliedAt = now();
            recorded.reply(given.text);
            void write();
          },
          /** Ends it, cut off when a newer request took over first. */
          async end(cutOff: boolean) {
            recorded.exchange.cutOff = cutOff;
            try {
              await write();
            } finally {
              if (underWay.get(thread) === ended) underWay.delete(thread);
              finish();
            }
          },
        };
      } catch (error) {
        if (underWay.get(thread) === ended) underWay.delete(thread);
        finish();
        throw error;
      }
    },

    /** Threads, newest first, Archived's or the others, a page at a time. */
    async list(input: { archived: boolean; after?: string }) {
      const archived = input.archived
        ? isNotNull(threads.archivedAt)
        : isNull(threads.archivedAt);
      const from = input.after ? parseCursor(input.after) : undefined;
      const rows = await db
        .select()
        .from(threads)
        .where(
          and(
            archived,
            from
              ? or(
                  lt(threads.lastAt, from.lastAt),
                  and(eq(threads.lastAt, from.lastAt), lt(threads.id, from.id)),
                )
              : undefined,
          ),
        )
        .orderBy(desc(threads.lastAt), desc(threads.id))
        .limit(pageSize + 1);
      const [counted] = await db
        .select({ count: count() })
        .from(threads)
        .where(isNotNull(threads.archivedAt));
      const page = rows.slice(0, pageSize);
      return {
        threads: page.map(threadShown),
        archivedCount: counted?.count ?? 0,
        next: rows.length > pageSize ? cursorOf(page.at(-1)!) : null,
      };
    },

    /** A thread and its exchanges, oldest first, a page back at a time. */
    async read(input: { thread: string; before?: number }) {
      const thread = await threadRow(input.thread);
      const rows = await db
        .select()
        .from(exchanges)
        .where(
          and(
            eq(exchanges.threadId, thread.id),
            input.before === undefined
              ? undefined
              : lt(exchanges.id, input.before),
          ),
        )
        .orderBy(desc(exchanges.id))
        .limit(pageSize + 1);
      const page = rows.slice(0, pageSize).reverse();
      return {
        thread: threadShown(thread),
        exchanges: page.map(exchangeShown),
        before: rows.length > pageSize ? page[0]!.id : null,
      };
    },

    /** Moves a thread to Archived, or back. */
    async archive(input: { thread: string; archived: boolean }) {
      const thread = await threadRow(input.thread);
      const archivedAt = input.archived ? (thread.archivedAt ?? now()) : null;
      await db
        .update(threads)
        .set({ archivedAt })
        .where(eq(threads.id, thread.id));
      return threadShown({ ...thread, archivedAt });
    },

    async delete(input: { thread: string }) {
      const thread = await threadRow(input.thread);
      await db.delete(threads).where(eq(threads.id, thread.id));
    },

    /** Deletes every thread, archived or not. */
    async deleteAll() {
      const [counted] = await db.select({ count: count() }).from(threads);
      await db.delete(threads);
      return counted?.count ?? 0;
    },

    /**
     * Moves threads nobody has asked in for `archiveAfter` days to
     * Archived, and deletes those that have been there `deleteAfter` days.
     */
    async tidy(keeping: Keeping) {
      const at = now();
      if (keeping.archiveAfter !== null) {
        await db
          .update(threads)
          .set({ archivedAt: at })
          .where(
            and(
              isNull(threads.archivedAt),
              lt(threads.lastAt, at - keeping.archiveAfter * dayMs),
            ),
          );
      }
      if (keeping.deleteAfter !== null) {
        const before = at - keeping.deleteAfter * dayMs;
        await db
          .delete(threads)
          .where(
            and(
              isNotNull(threads.archivedAt),
              lt(threads.archivedAt, before),
              lt(threads.lastAt, before),
            ),
          );
      }
    },
  };
}

export type Threads = ReturnType<typeof createThreads>;
export type Recording = Awaited<ReturnType<Threads["begin"]>>;
