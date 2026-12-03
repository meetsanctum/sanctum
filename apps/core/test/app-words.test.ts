import {
  choice,
  defineAction,
  defineApp,
  defineEvent,
  defineTrigger,
  fieldTitle,
  settingWords,
  toStaticManifest,
  type AiCanUse,
  type AppInfo,
  type Language,
  type ManifestInfo,
  type PieceInfo,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { checkManifest } from "../src/app-host/contract.js";
import { connect } from "./agents-support.js";
import { apart, base, running, useCleanUps } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import { claimed, get, post, sharedClient, testCore } from "./support.js";
import { addWorkflow, steps } from "./workflows-support.js";

// An app's words in English and German: the core keeps both and picks one
// for clients, the home's language where screens follow it, while AI agents
// read English and the activity log keeps English.

useCleanUps();

const glow = defineAction({
  id: "lamp.glow",
  title: { en: "Glow", de: "Leuchten" },
  tier: "write",
  input: z.object({
    level: z
      .number()
      .int()
      .min(1)
      .max(3)
      .meta(fieldTitle({ en: "Level", de: "Stufe" })),
  }),
  output: z.object({}),
  assistant: { starts: "on", description: "Makes the lamp glow." },
  words: {
    sentence: { en: "Glow at level {level}", de: "Auf Stufe {level} leuchten" },
    preview: { level: "2" },
  },
  run: async () => ({}),
});

const lit = defineEvent({
  id: "lamp.lit",
  payload: z.object({ colour: z.enum(["warm", "cool"]) }),
});

const lamp = defineApp({
  ...base,
  id: "sanctum.example",
  name: { en: "Lamp", de: "Lampe" },
  core: "^2.1.0",
  summary: { en: "Lights a lamp.", de: "Macht eine Lampe an." },
  permissions: [
    {
      id: "places.read",
      reason: { en: "Knows your rooms.", de: "Kennt deine Räume." },
      needed: true,
    },
  ],
  settings: z.object({
    bright: z
      .boolean()
      .default(true)
      .meta(
        settingWords({
          title: { en: "Bright", de: "Hell" },
          description: {
            en: "Use the brighter setting.",
            de: "Die hellere Einstellung verwenden.",
          },
        }),
      ),
  }),
  actions: [glow],
  events: [lit],
  provides: {
    triggers: [
      defineTrigger({
        id: "lamp.litUp",
        title: { en: "A lamp lights up", de: "Eine Lampe geht an" },
        event: lit,
        config: z.object({
          colour: choice({
            warm: { en: "warm", de: "warm" },
            cool: { en: "cool", de: "kühl" },
          })
            .meta(fieldTitle({ en: "Colour", de: "Farbe" }))
            .optional(),
        }),
        words: {
          sentence: {
            en: "A lamp lights up {colour}",
            de: "Eine Lampe geht {colour} an",
          },
          presets: [
            {
              title: {
                en: "A lamp lights up cool",
                de: "Eine Lampe geht kühl an",
              },
              config: { colour: "cool" },
            },
          ],
        },
      }),
    ],
    steps: [glow],
  },
});

// A piece's config schema, as the workflow editor reads it.
const fieldOf = (piece: PieceInfo | undefined, field: string) =>
  (piece?.config as { properties: Record<string, Record<string, unknown>> })
    .properties[field];

async function lampHome(screenLanguage: boolean, language: Language = "de") {
  const { core } = await apart(lamp, { screenLanguage });
  await running(core, lamp.id);
  const maya = await claimed(core);
  const changed = await post(
    core,
    "/api/places/home/update",
    { language },
    maya,
  );
  expect(changed.statusCode).toBe(200);
  const app = async () =>
    ((await get(core, "/api/apps", maya)).json() as AppInfo[]).find(
      ({ id }) => id === lamp.id,
    )!;
  return { core, maya, app };
}

describe("an app's words", () => {
  it("reach personal and shared clients in their own languages", async () => {
    const { core, maya, app } = await lampHome(true, "en");
    core.people.update(maya.person.id, { language: "de" });
    const shared = sharedClient(core);

    expect(await app()).toMatchObject({
      language: "de",
      name: "Lampe",
      requests: [{ reason: "Kennt deine Räume." }],
      settings: {
        properties: {
          bright: {
            title: "Hell",
            description: "Die hellere Einstellung verwenden.",
          },
        },
      },
    });
    const manifest = (
      await get(core, `/api/apps/${lamp.id}/manifest`, maya)
    ).json() as ManifestInfo;
    expect(manifest).toMatchObject({
      name: "Lampe",
      summary: "Macht eine Lampe an.",
      actions: [{ title: "Leuchten" }],
    });
    const pieces = (
      await get(core, "/api/workflows/pieces", maya)
    ).json() as PieceInfo[];
    const litUp = pieces.find(({ id }) => id === "lamp.litUp");
    expect(litUp).toMatchObject({
      title: "Eine Lampe geht an",
      sentence: "Eine Lampe geht {colour} an",
      presets: [{ title: "Eine Lampe geht kühl an" }],
    });
    expect(fieldOf(litUp, "colour")).toMatchObject({
      title: "Farbe",
      labels: { warm: "warm", cool: "kühl" },
    });
    const step = pieces.find(({ id }) => id === glow.id);
    expect(step?.sentence).toBe("Auf Stufe {level} leuchten");
    expect(fieldOf(step, "level")?.title).toBe("Stufe");
    expect(manifest.provides.triggers[0]?.config).toMatchObject({
      properties: { colour: { title: "Farbe" } },
    });
    expect(manifest.provides.steps[0]?.words).toMatchObject({
      sentence: "Auf Stufe {level} leuchten",
      preview: { level: "2" },
    });
    const canUse = (
      await get(core, "/api/agents/can-use", maya)
    ).json() as AiCanUse;
    expect(canUse.offers.find(({ id }) => id === glow.id)?.title).toBe(
      "Leuchten",
    );

    const sharedManifest = (
      await get(core, `/api/apps/${lamp.id}/manifest`, shared)
    ).json<ManifestInfo>();
    expect(sharedManifest).toMatchObject({
      name: "Lamp",
      summary: "Lights a lamp.",
      actions: [{ title: "Glow" }],
    });
    const sharedPieces = (
      await get(core, "/api/workflows/pieces", shared)
    ).json<PieceInfo[]>();
    expect(sharedPieces.find(({ id }) => id === "lamp.litUp")?.title).toBe(
      "A lamp lights up",
    );
    expect(sharedPieces.find(({ id }) => id === glow.id)?.sentence).toBe(
      "Glow at level {level}",
    );
    const english = (
      await get(core, "/api/workflows/pieces?language=en", maya)
    ).json<PieceInfo[]>();
    expect(english.find(({ id }) => id === "lamp.litUp")?.title).toBe(
      "A lamp lights up",
    );
    const sharedOffers = (
      await get(core, "/api/agents/can-use", shared)
    ).json<AiCanUse>();
    expect(sharedOffers.offers.find(({ id }) => id === glow.id)?.title).toBe(
      "Glow",
    );
  });

  it("words built-in pieces and their options in the requested language", async () => {
    const core = await testCore({ screenLanguage: true });
    const maya = await claimed(core);
    core.people.update(maya.person.id, { language: "de" });
    const path = "/api/workflows/pieces";
    const german = (await get(core, path, maya)).json<PieceInfo[]>();
    const builtIn = german.filter(({ app }) => app === null);
    const time = builtIn.find(
      ({ kind, id }) => kind === "trigger" && id === "time",
    );
    expect(time).toMatchObject({
      title: "Zu einer Uhrzeit",
      group: "Time",
      sentence: "Um {time} {days}",
    });
    expect(fieldOf(time, "time")).toMatchObject({
      title: "Uhrzeit",
      timeOfDay: true,
    });
    const sun = builtIn.find(({ id }) => id === "sun");
    expect(sun?.presets[0]).toMatchObject({
      title: "Bei Sonnenaufgang",
      sentence: "Bei Sonnenaufgang, {offsetMinutes}",
      config: { event: "sunrise" },
    });
    expect(fieldOf(sun, "event")?.labels).toEqual({
      sunrise: "Sonnenaufgang",
      sunset: "Sonnenuntergang",
    });
    const device = builtIn.find(
      ({ kind, id }) => kind === "trigger" && id === "device",
    );
    expect(fieldOf(device, "device")).toMatchObject({
      title: "Gerät",
      names: "device",
    });

    const english = (await get(core, `${path}?language=en`, maya)).json<
      PieceInfo[]
    >();
    expect(
      english.find(({ kind, id }) => kind === "trigger" && id === "time"),
    ).toMatchObject({
      title: "At a time of day",
      sentence: "At {time} {days}",
    });
  });

  it("saves a preference whose title and description are translated", async () => {
    const { core, maya } = await lampHome(true);
    const path = `/api/apps/${lamp.id}/settings`;
    expect((await get(core, path, maya)).json()).toEqual({ bright: true });
    const answer = await post(core, `${path}/update`, { bright: false }, maya);
    expect(answer.statusCode).toBe(200);
    expect((await get(core, path, maya)).json()).toEqual({ bright: false });
  });

  it("check a workflow's config against schemas with translated titles", async () => {
    const { core, maya } = await lampHome(true);
    const workflow = await addWorkflow(core, maya.token, {
      graph: steps(
        {
          id: "lit",
          kind: "trigger",
          app: lamp.id,
          piece: "lamp.litUp",
          config: { colour: "cool" },
        },
        {
          id: "glow",
          kind: "step",
          app: lamp.id,
          piece: glow.id,
          config: { level: 2 },
        },
      ),
    });
    expect(workflow.id).toBeTruthy();
    const refused = await post(
      core,
      "/api/workflows/add",
      {
        name: "Too bright",
        graph: steps(
          { id: "t", kind: "trigger", piece: "manual", config: {} },
          {
            id: "glow",
            kind: "step",
            app: lamp.id,
            piece: glow.id,
            config: { level: 9 },
          },
        ),
      },
      maya,
    );
    expect(refused.statusCode).toBe(400);
    expect(refused.json().problems).toContainEqual(
      expect.objectContaining({ node: "glow", field: "level" }),
    );
  });

  it("stay English for AI agents, and the activity log keeps their ids", async () => {
    const { core, maya } = await lampHome(true);
    const agent = core.auth.clients.createAgent({
      name: "Codex on the office Mac",
      platform: "macos",
      addedBy: { kind: "person", id: maya.person.id },
    });
    const { tools } = await (
      await connect(core, agent.token)
    ).listTools(undefined, { cacheMode: "bypass" });
    expect(
      tools.find(({ name }) => name === "sanctum_example__lamp_glow")
        ?.inputSchema,
    ).toMatchObject({ properties: { level: { title: "Level" } } });

    expect(
      core.agentsCanUse.list().offers.find(({ id }) => id === glow.id)?.title,
    ).toBe("Glow");
    await post(
      core,
      "/api/agents/can-use/offer",
      { app: lamp.id, id: glow.id, on: false },
      maya,
    );
    const entry = core.activity
      .recent()
      .find(({ action }) => action === "agents.can-use")!;
    expect(entry.detail).toEqual({
      app: lamp.id,
      item: glow.id,
      offerKind: "action",
      on: false,
    });
    expect(core.activityViews.info(entry).detail).toMatchObject({
      title: "Leuchten",
    });
  });

  it("are English while screens are", async () => {
    const { app } = await lampHome(false);

    expect(await app()).toMatchObject({
      name: "Lamp",
      requests: [{ reason: "Knows your rooms." }],
    });
  });

  it("reach live clients in the home's new language, which they read apps in again", async () => {
    const { core, maya, app } = await lampHome(true, "en");
    const live = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "de" }, maya);

    await expect
      .poll(() => live.messages.filter((each) => each.type === "language"))
      .toEqual([
        { type: "language", language: "en" },
        { type: "language", language: "de" },
      ]);
    expect(await app()).toMatchObject({ name: "Lampe", language: "de" });
    // What changes next reaches it in German too.
    await post(core, `/api/apps/${lamp.id}/off`, { off: true }, maya);
    await expect
      .poll(() =>
        live.messages
          .filter((each) => each.type === "app")
          .map((each) => each.app as AppInfo),
      )
      .toContainEqual(
        expect.objectContaining({ id: lamp.id, name: "Lampe", state: "off" }),
      );
  });

  it("are refused from a manifest without English", () => {
    const manifest = toStaticManifest(lamp);
    expect(() => checkManifest(manifest)).not.toThrow();
    expect(() =>
      checkManifest({ ...manifest, name: { de: "Lampe" } as never }),
    ).toThrow();
    expect(() =>
      checkManifest({
        ...manifest,
        actions: [
          { ...manifest.actions[0]!, title: { en: "Glow", de: 1 } as never },
        ],
      }),
    ).toThrow();
  });

  it("are refused from a schema whose title has no English", () => {
    const manifest = toStaticManifest(lamp);
    const [action] = manifest.actions;
    expect(() =>
      checkManifest({
        ...manifest,
        actions: [
          {
            ...action!,
            input: {
              ...action!.input,
              properties: {
                level: { type: "integer", title: { de: "Stufe" } },
              },
            },
          } as never,
        ],
      }),
    ).toThrow(/title needs words in English/);
  });

  it.each([
    ["triggers", { sentence: null }, "sentence"],
    ["triggers", { presets: [{ config: {} }] }, "presets"],
    ["conditions", { card: { name: { de: "Lampe" } } }, "name"],
    [
      "steps",
      { sentence: "Glow at {level}", preview: { level: null } },
      "preview",
    ],
    ["steps", { sentence: { en: "Glow at {level}", de: "Leuchten" } }, "same"],
  ] as const)(
    "rejects invalid workflow words in %s",
    (kind, words, problem) => {
      const manifest = toStaticManifest(lamp);
      const piece = manifest.provides[kind][0] ?? manifest.provides.steps[0]!;
      const providesWith = (entry: unknown) => ({
        ...manifest.provides,
        [kind]: [entry],
      });
      const { words: _, ...withoutWords } = piece;

      expect(() =>
        checkManifest({ ...manifest, provides: providesWith(withoutWords) }),
      ).not.toThrow();
      expect(() =>
        checkManifest({
          ...manifest,
          provides: providesWith({ ...piece, words: null }),
        }),
      ).not.toThrow();
      expect(() =>
        checkManifest({
          ...manifest,
          provides: providesWith({ ...piece, words }),
        }),
      ).toThrow(new RegExp(problem));
    },
  );

  it("checks display words before a package can be used", () => {
    const manifest = toStaticManifest(lamp);
    const widgets = [{ id: "lamp.card", title: { en: "Lamp", de: "Lampe" } }];
    const withWidget = {
      ...manifest,
      provides: { ...manifest.provides, widgets },
    } as typeof manifest;
    expect(() => checkManifest(withWidget)).not.toThrow();
    expect(() =>
      checkManifest({
        ...withWidget,
        provides: {
          ...withWidget.provides,
          widgets: [{ ...widgets[0], title: {} }],
        },
      } as typeof manifest),
    ).toThrow(/widgets.*title/);
  });
});
