import {
  defineAction,
  defineApp,
  defineEvent,
  defineTrigger,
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
import { apart, base, running, useCleanUps } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import { claimed, get, post } from "./support.js";

// An app's words in English and German: the core keeps both and picks one
// for clients, the home's language where screens follow it, while AI agents
// read English and the activity log keeps English.

useCleanUps();

const glow = defineAction({
  id: "lamp.glow",
  title: { en: "Glow", de: "Leuchten" },
  tier: "write",
  input: z.object({}),
  output: z.object({}),
  assistant: { starts: "on", description: "Makes the lamp glow." },
  run: async () => ({}),
});

const lit = defineEvent({
  id: "lamp.lit",
  payload: z.object({}),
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
        config: z.object({}),
      }),
    ],
  },
});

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
  it("reach clients in the home's language where screens follow it", async () => {
    const { core, maya, app } = await lampHome(true);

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
    expect(pieces.find(({ id }) => id === "lamp.litUp")?.title).toBe(
      "Eine Lampe geht an",
    );
    const canUse = (
      await get(core, "/api/agents/can-use", maya)
    ).json() as AiCanUse;
    expect(canUse.offers.find(({ id }) => id === glow.id)?.title).toBe(
      "Leuchten",
    );
  });

  it("saves a preference whose title and description are translated", async () => {
    const { core, maya } = await lampHome(true);
    const path = `/api/apps/${lamp.id}/settings`;
    expect((await get(core, path, maya)).json()).toEqual({ bright: true });
    const answer = await post(core, `${path}/update`, { bright: false }, maya);
    expect(answer.statusCode).toBe(200);
    expect((await get(core, path, maya)).json()).toEqual({ bright: false });
  });

  it("stay English for AI agents and in the activity log", async () => {
    const { core, maya } = await lampHome(true);

    expect(
      core.agentsCanUse.list().offers.find(({ id }) => id === glow.id)?.title,
    ).toBe("Glow");
    await post(
      core,
      "/api/agents/can-use/offer",
      { app: lamp.id, id: glow.id, on: false },
      maya,
    );
    expect(
      core.activity.recent().find(({ action }) => action === "agents.can-use")
        ?.detail,
    ).toMatchObject({ title: "Glow" });
  });

  it("are English while screens are", async () => {
    const { app } = await lampHome(false);

    expect(await app()).toMatchObject({
      name: "Lamp",
      requests: [{ reason: "Knows your rooms." }],
    });
  });

  it("reach live clients again when the home's language changes", async () => {
    const { core, maya } = await lampHome(true, "en");
    const live = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "de" }, maya);

    await expect
      .poll(() =>
        live.messages
          .filter((each) => each.type === "app")
          .map((each) => each.app as AppInfo),
      )
      .toContainEqual(
        expect.objectContaining({ id: lamp.id, name: "Lampe", language: "de" }),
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
