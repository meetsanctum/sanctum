import type { ActivityPage, StaticManifest } from "@meetsanctum/app-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { createAppWords } from "../src/activity/app-words.js";
import { openCoreDatabase } from "../src/database.js";
import { lampsCore } from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";

// The activity log keeps an app's id and its action's, offer's or problem's,
// and words them in the reader's language when they are shown, from the
// words the core keeps of each app as it installs it. Entries from before
// show the English words they kept.

async function database() {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-app-words-"));
  const open = openCoreDatabase(folder);
  onTestFinished(async () => {
    open.close();
    await rm(folder, { recursive: true, force: true });
  });
  return open.db;
}

async function nudges(core: TestCore, token: string) {
  const response = await get(core, "/api/activity", { token });
  expect(response.statusCode).toBe(200);
  const page: ActivityPage = await response.json();
  return page.entries.filter((entry) => entry.action === "lamps.nudge");
}

async function nudgedHome(options: { screenLanguage: boolean }) {
  const home = await lampsCore(options);
  const changed = await post(
    home.core,
    "/api/places/home/update",
    { language: "de" },
    home.maya,
  );
  expect(changed.statusCode).toBe(200);
  const nudged = await post(
    home.core,
    "/api/apps/test.lamps/actions/lamps.nudge",
    { device: home.lamp },
    home.maya,
  );
  expect(nudged.statusCode).toBe(200);
  return home;
}

// A manifest with only what the log words entries with.
const manifest = (words: {
  name: StaticManifest["name"];
  actions: { id: string; title: string; done?: string }[];
  entities?: { id: string; title: string }[];
  problems?: Record<string, { words: string }>;
}) =>
  ({
    id: "sanctum.example",
    name: words.name,
    actions: words.actions.map(({ id, title, done }) => ({
      id,
      title,
      ...(done ? { aboutDevice: { done } } : {}),
    })),
    provides: { entities: words.entities ?? [] },
    driver: words.problems ? { problems: words.problems } : null,
  }) as unknown as StaticManifest;

describe("an app's words in the activity log", () => {
  it("are kept by id and shown in the language screens get", async () => {
    const { core, maya, lamp } = await nudgedHome({ screenLanguage: true });

    const [entry] = await nudges(core, maya.token);
    expect(entry).toMatchObject({
      title: "Anstupsen",
      done: "Hat es angestupst",
      app: { id: "test.lamps", name: "Lampen" },
      subject: { type: "device", id: lamp },
    });
    const kept = core.activity
      .recent()
      .find((each) => each.action === "lamps.nudge")!;
    expect(kept.detail).toEqual({ name: "Light" });
  });

  it("are shown in English while screens stay English", async () => {
    const { core, maya } = await nudgedHome({ screenLanguage: false });

    expect(await nudges(core, maya.token)).toMatchObject([
      {
        title: "Nudge it",
        done: "Nudged it",
        app: { id: "test.lamps", name: "Lamps" },
      },
    ]);
  });

  it("leave an entry from before with the words it kept", async () => {
    const { core, maya, lamp } = await lampsCore({ screenLanguage: true });
    core.activity.for("test.lamps")({
      action: "lamps.nudge",
      outcome: "ok",
      subjectId: lamp,
      personId: maya.person.id,
      detail: {
        name: "Light",
        actionTitle: "Nudge it then",
        actionDone: "Nudged it then",
      },
    });

    expect(await nudges(core, maya.token)).toMatchObject([
      {
        title: "Nudge it then",
        done: "Nudged it then",
        detail: null,
        subject: { type: "device", id: lamp },
      },
    ]);
  });

  it("name what an app offers AI agents by its id, and keep a title from before", async () => {
    const { core } = await lampsCore();
    const record = core.activity.for("agents");
    const now = record({
      action: "agents.can-use",
      outcome: "ok",
      subjectId: "lamps.nudge",
      detail: { app: "test.lamps", item: "lamps.nudge", on: true },
    });
    const before = record({
      action: "agents.can-use",
      outcome: "ok",
      subjectId: "lamps.nudge",
      detail: {
        app: "test.lamps",
        item: "lamps.nudge",
        title: "Nudge it then",
        on: true,
      },
    });

    const titleOf = (id: string) =>
      core.activityViews.info(core.activity.get(id)!).detail?.title;
    expect(titleOf(now)).toBe("Nudge it");
    expect(titleOf(before)).toBe("Nudge it then");
  });
});

describe("the words the core keeps of an app", () => {
  it("take a new version's words and keep what it no longer has, across restarts", async () => {
    const db = await database();
    createAppWords(db).keep(
      manifest({
        name: "Example",
        actions: [
          { id: "example.dim", title: "Dim it", done: "Dimmed it" },
          { id: "example.blink", title: "Blink it", done: "Blinked it" },
        ],
        entities: [{ id: "example.note", title: "Note" }],
        problems: { loose: { words: "Its plug is loose" } },
      }),
    );
    createAppWords(db).keep(
      manifest({
        name: { en: "Example", de: "Beispiel" },
        actions: [{ id: "example.dim", title: "Dim", done: "Dimmed" }],
      }),
    );

    const words = createAppWords(db);
    expect(words.name("sanctum.example", "de")).toBe("Beispiel");
    expect(words.action("sanctum.example", "example.dim", "de")).toEqual({
      title: "Dim",
      done: "Dimmed",
    });
    expect(words.action("sanctum.example", "example.blink", "en")).toEqual({
      title: "Blink it",
      done: "Blinked it",
    });
    expect(words.offer("sanctum.example", "example.note", "en")).toBe("Note");
    expect(words.offer("sanctum.example", "example.dim", "en")).toBe("Dim");
    expect(words.problem("sanctum.example", "loose", "en")).toBe(
      "Its plug is loose",
    );
  });

  it("know nothing of an app or id they never kept", async () => {
    const db = await database();
    const words = createAppWords(db);
    words.keep(manifest({ name: "Example", actions: [] }));

    expect(words.name("sanctum.other", "en")).toBeNull();
    for (const id of ["__proto__", "toString", "constructor"]) {
      expect(words.action("sanctum.example", id, "en")).toBeNull();
      expect(words.offer("sanctum.example", id, "en")).toBeNull();
      expect(words.problem("sanctum.example", id, "en")).toBeNull();
    }
  });
});
