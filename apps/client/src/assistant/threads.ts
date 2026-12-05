import type { ModelPlace, RequestReply } from "@meetsanctum/app-sdk";

import { coreJson } from "../core-fetch";
import type { Turn, Turns } from "./turns";

// The household's conversations as the core relays them from the Assistant,
// which keeps them: a page of threads at a time, newest first, and one
// thread's exchanges, a page back at a time. Each thread says whether a
// request runs in it now, and the model source it chose, if any.

/** A thread as Conversations lists it. */
export type ListedThread = {
  id: string;
  /** What was first asked in it. */
  title: string;
  from: "speaker" | "client";
  startedAt: string;
  lastAt: string;
  archived: boolean;
  /** The model source it chose in place of the home's, by the core's id. */
  source: string | null;
  running: boolean;
};

/** One request in a thread and what came of it. */
export type ThreadExchange = {
  id: number;
  asked: string;
  at: string;
  how: "spoken" | "typed";
  from: string;
  answeredIn: ModelPlace;
  model: string | null;
  reply: RequestReply | null;
  cutOff: boolean;
};

export type ThreadPage = {
  threads: ListedThread[];
  archivedCount: number;
  next: string | null;
};

export type ReadThread = {
  thread: ListedThread;
  /** The request under way in this thread, if any. */
  request: string | null;
  exchanges: ThreadExchange[];
  /** Where the page before this one ends, or null at its start. */
  before: number | null;
};

export const listThreads = (archived: boolean, after?: string) => {
  const query = new URLSearchParams();
  if (archived) query.set("archived", "true");
  if (after) query.set("after", after);
  const search = query.size > 0 ? `?${query}` : "";
  return coreJson<ThreadPage>(`/api/assistant/threads${search}`);
};

export const readThread = (thread: string, before?: number) =>
  coreJson<ReadThread>(
    `/api/assistant/threads/${encodeURIComponent(thread)}${before ? `?before=${before}` : ""}`,
  );

export const archiveThread = (thread: string, archived: boolean) =>
  coreJson("/api/assistant/threads/archive", {
    method: "POST",
    json: { thread, archived },
  });

export const deleteThread = (thread: string) =>
  coreJson("/api/assistant/threads/delete", {
    method: "POST",
    json: { thread },
  });

/**
 * An exchange as one of the chat's turns: answered, or ended without a
 * reply. The last of a thread that runs is still under way: its request
 * id identifies its live events. Kept exchanges come before any sent here,
 * by keys below zero.
 */
export function turnOf(exchange: ThreadExchange, request: string | null): Turn {
  return {
    key: -exchange.id,
    text: exchange.asked,
    at: Date.parse(exchange.at),
    place: exchange.answeredIn,
    ...(exchange.model ? { model: exchange.model } : {}),
    ...(exchange.reply ? { reply: exchange.reply } : {}),
    ...(request
      ? { request }
      : { ended: exchange.cutOff ? ("taken_over" as const) : "done" }),
  };
}

/** A thread read, as the chat's state: its turns, in order. */
export function turnsOf(read: ReadThread, next: number): Turns {
  const last = read.exchanges.at(-1);
  return {
    thread: read.thread.id,
    turns: read.exchanges.map((exchange) =>
      turnOf(
        exchange,
        read.thread.running &&
          exchange === last &&
          !exchange.reply &&
          !exchange.cutOff
          ? read.request
          : null,
      ),
    ),
    early: new Map(),
    next,
  };
}

/** Threads under Today, Yesterday and Earlier, by the home's days. */
export type ThreadGroup = "today" | "yesterday" | "earlier";

/** The day before a YYYY-MM-DD date, as one. */
export function dayBefore(date: string) {
  const noon = Date.parse(`${date}T12:00:00Z`);
  return new Date(noon - 24 * 60 * 60_000).toISOString().slice(0, 10);
}

/**
 * Threads in the groups they fall under, newest first, by `dateOf`, the
 * home's date of a time, and today's.
 */
export function groupThreads(
  threads: readonly ListedThread[],
  dateOf: (at: number) => string,
  today: string,
) {
  const yesterday = dayBefore(today);
  const groups = new Map<ThreadGroup, ListedThread[]>();
  for (const thread of threads) {
    const date = dateOf(Date.parse(thread.lastAt));
    const group: ThreadGroup =
      date >= today ? "today" : date === yesterday ? "yesterday" : "earlier";
    groups.set(group, [...(groups.get(group) ?? []), thread]);
  }
  return (["today", "yesterday", "earlier"] as const).flatMap((group) => {
    const listed = groups.get(group);
    return listed ? [{ group, threads: listed }] : [];
  });
}
