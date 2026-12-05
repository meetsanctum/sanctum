import type { AssistantRequest } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createThreads } from "../src/threads.js";
import { exchanges } from "../src/schema.js";
import {
  json,
  startAssistant,
  testHistoryKey,
  testThread,
} from "./request-support.js";

const request: AssistantRequest = {
  text: "hello",
  thread: testThread,
  historyKey: testHistoryKey,
  how: "typed",
  language: "en",
  room: null,
  from: { kind: "client", name: "Kitchen Tablet" },
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("recording an exchange", () => {
  it.each(["select", "insert"] as const)(
    "releases the thread when its initial %s fails",
    async (operation) => {
      vi.useFakeTimers();
      const assistant = await startAssistant();
      const threads = createThreads(assistant.db);
      const error = new Error("The database is unavailable");
      const failed = vi
        .spyOn(assistant.db, operation)
        .mockImplementationOnce(() => {
          throw error;
        });
      await expect(threads.begin(request, null)).rejects.toThrow(error);
      failed.mockRestore();
      // No clock advance releases a stale exchange's two-second timeout.
      const following = await threads.begin(request, null);
      following.reply({ text: "Hello." });
      await following.end(false);
      expect((await assistant.db.select().from(exchanges))[0]?.reply).toEqual({
        text: "Hello.",
      });
    },
  );

  it("reports a failed final save and releases the next request waiting in its thread", async () => {
    vi.useFakeTimers();
    const assistant = await startAssistant();
    const threads = createThreads(assistant.db);
    const recording = await threads.begin(request, null);
    const error = new Error("The disk is full");
    const update = vi.spyOn(assistant.db, "update").mockImplementation(() => {
      throw error;
    });
    recording.tool("history", {})(json({ entries: [] }));
    recording.reply({ text: "Hello." });
    // begin() waits for end(), with no clock advance to release its timeout.
    const next = threads.begin({ ...request, text: "hello again" }, null);
    await expect(recording.end(false)).rejects.toThrow(error);
    update.mockRestore();
    const following = await next;
    following.reply({ text: "Hello again." });
    await following.end(false);
    expect((await assistant.db.select().from(exchanges)).at(-1)?.reply).toEqual(
      { text: "Hello again." },
    );
  });

  it("retries a failed intermediate write with the final snapshot", async () => {
    const assistant = await startAssistant();
    const threads = createThreads(assistant.db);
    const recording = await threads.begin(request, null);
    const update = vi
      .spyOn(assistant.db, "update")
      .mockImplementationOnce(() => {
        throw new Error("The database is busy");
      });
    recording.reply({ text: "Hello." });
    await expect(recording.end(false)).resolves.toBeUndefined();
    expect(update).toHaveBeenCalledTimes(2);
    expect((await assistant.db.select().from(exchanges))[0]?.reply).toEqual({
      text: "Hello.",
    });
  });
});
