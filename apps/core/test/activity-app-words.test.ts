import {
  defineApp,
  type ActivityPage,
  type LiveActivity,
  type StaticManifest,
} from "@meetsanctum/app-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { createAppWords } from "../src/activity/app-words.js";
import { openCoreDatabase } from "../src/database.js";
import { useCleanUps } from "./app-apart-support.js";
import { running, versions } from "./app-update-support.js";
import { lampsCore, openLive, radio } from "./devices-support.js";
import lamps from "./fixtures/apps/lamps/index.js";
import {
  claimed,
  get,
  post,
  sharedClient,
  testCore,
  type TestCore,
} from "./support.js";

// The activity log keeps an app's id and its action's, offer's or problem's,
// and words them in the reader's language when they are shown, from the
// words the core keeps of each app as it installs it. Entries from before
// show the English words they kept.

useCleanUps();

const appId = "sanctum.example";
const nudgeUrl = `/api/apps/${appId}/actions/lamps.nudge`;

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
  const home = await lampsCore({ ...options, lampAppId: appId });
  const changed = await post(
    home.core,
    "/api/places/home/update",
    { language: "de" },
    home.maya,
  );
  expect(changed.statusCode).toBe(200);
  const nudged = await post(
    home.core,
    nudgeUrl,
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
    id: appId,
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
  it("shows the same action in each client's language in reads and live updates", async () => {
    const { core, maya, lamp } = await lampsCore({
      screenLanguage: true,
      lampAppId: appId,
    });
    core.people.update(maya.person.id, { language: "de" });
    const shared = sharedClient(core);
    const hers = await openLive(core, maya.token);
    onTestFinished(() => hers.socket.close());
    const kitchen = await openLive(core, shared.token);
    onTestFinished(() => kitchen.socket.close());
    expect(
      (await post(core, nudgeUrl, { device: lamp }, maya)).statusCode,
    ).toBe(200);

    const [personalEntry] = await nudges(core, maya.token);
    const [sharedEntry] = await nudges(core, shared.token);
    expect(personalEntry).toMatchObject({ title: "Anstupsen" });
    expect(sharedEntry).toMatchObject({
      id: personalEntry!.id,
      title: "Nudge it",
    });

    const published = (messages: typeof hers.messages) =>
      messages
        .filter((each) => each.type === "activity")
        .map((each) => each.entry as LiveActivity["entry"])
        .find((entry) => entry.id === personalEntry!.id);
    await expect
      .poll(() => published(hers.messages))
      .toMatchObject({ title: "Anstupsen" });
    await expect
      .poll(() => published(kitchen.messages))
      .toMatchObject({ title: "Nudge it" });
  });

  it("are kept by id and shown in the language screens get", async () => {
    const { core, maya, lamp } = await nudgedHome({ screenLanguage: true });

    const [entry] = await nudges(core, maya.token);
    expect(entry).toMatchObject({
      title: "Anstupsen",
      done: "Hat es angestupst",
      app: { id: appId, name: "Lampen" },
      subject: { type: "device", id: lamp },
    });
    const kept = core.activity
      .recent()
      .find((each) => each.action === "lamps.nudge")!;
    // The device's name as it was, in the home's language.
    expect(kept.detail).toEqual({ name: "Licht", deviceAction: true });
  });

  it("are shown in English while screens stay English", async () => {
    const { core, maya } = await nudgedHome({ screenLanguage: false });

    expect(await nudges(core, maya.token)).toMatchObject([
      {
        title: "Nudge it",
        done: "Nudged it",
        app: { id: appId, name: "Lamps" },
      },
    ]);
  });

  it("leave an entry from before with the words it kept", async () => {
    const { core, maya, lamp } = await lampsCore({ lampAppId: appId });
    const old = core.activity.for(appId)({
      action: "lamps.nudge",
      outcome: "ok",
      subjectId: lamp,
      personId: maya.person.id,
      clientId: maya.client.id,
      detail: {
        name: "Light",
        actionTitle: "Nudge it then",
        actionDone: "Nudged it then",
      },
    });
    const nudged = await post(core, nudgeUrl, { device: lamp }, maya);
    expect(nudged.statusCode).toBe(200);

    expect(await nudges(core, maya.token)).toMatchObject([
      { title: "Nudge it", done: "Nudged it", count: 1 },
      {
        id: old,
        count: 1,
        title: "Nudge it then",
        done: "Nudged it then",
        detail: null,
        subject: { type: "device", id: lamp },
      },
    ]);
  });

  it("keep the device and completion phrase of calls made before an action changed", async () => {
    radio.reset();
    await radio.add("lamp-1", "light", "Kitchen lamp");
    const home = await versions();
    const before = await home.coreWith(defineApp({ ...lamps, id: appId }));
    await running(before, appId);
    const maya = await claimed(before);
    const lamp = before.devices.list()[0]!.id;
    expect(
      (await post(before, nudgeUrl, { device: lamp }, maya)).statusCode,
    ).toBe(200);

    const after = await home.coreWith(
      defineApp({
        ...lamps,
        id: appId,
        version: "0.2.0",
        actions: lamps.actions.map((action) => ({
          ...action,
          aboutDevice: undefined,
        })),
      }),
    );
    await running(after, appId);
    expect(
      (await post(after, nudgeUrl, { device: lamp }, maya)).statusCode,
    ).toBe(200);
    expect(await nudges(after, maya.token)).toMatchObject([
      { done: null, subject: null },
      { done: "Nudged it", subject: { type: "device", id: lamp } },
    ]);
  });

  it("show app removal and data deletion as lifecycle entries", async () => {
    radio.reset();
    const app = defineApp({
      ...lamps,
      id: appId,
      actions: ["app.remove", "app.delete"].map((id) => ({
        ...lamps.actions[0]!,
        id,
      })),
    });
    const core = await testCore({ apps: [{ app, origin: "official" }] });
    const maya = await claimed(core);
    for (const route of ["remove", "data/delete"]) {
      expect(
        (await post(core, `/api/apps/${appId}/${route}`, {}, maya)).statusCode,
      ).toBe(200);
    }

    const page = (await get(core, "/api/activity", maya)).json<ActivityPage>();
    expect(page.entries).toEqual(
      expect.arrayContaining(
        ["app.remove", "app.delete"].map((action) =>
          expect.objectContaining({
            action,
            outcome: "ok",
            app: { id: appId, name: "Lamps" },
            subject: null,
            done: null,
          }),
        ),
      ),
    );
  });

  it("name what an app offers AI agents by its id, and keep a title from before", async () => {
    const { core } = await lampsCore({ lampAppId: appId });
    const record = core.activity.for("agents");
    const now = record({
      action: "agents.can-use",
      outcome: "ok",
      subjectId: "lamps.nudge",
      detail: {
        app: appId,
        item: "lamps.nudge",
        offerKind: "action",
        on: true,
      },
    });
    const before = record({
      action: "agents.can-use",
      outcome: "ok",
      subjectId: "lamps.nudge",
      detail: {
        app: appId,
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
          { id: "example.tap", title: "Tap it", done: "Tapped it" },
        ],
        entities: [{ id: "example.note", title: "Note" }],
        problems: { loose: { words: "Its plug is loose" } },
      }),
    );
    createAppWords(db).keep(
      manifest({
        name: { en: "Example", de: "Beispiel" },
        actions: [
          { id: "example.dim", title: "Dim", done: "Dimmed" },
          { id: "example.tap", title: "Tap" },
        ],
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
    expect(words.action("sanctum.example", "example.tap", "en")).toEqual({
      title: "Tap",
      done: "Tapped it",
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
