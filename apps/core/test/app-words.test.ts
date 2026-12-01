import {
  defineAction,
  defineApp,
  defineEvent,
  defineTrigger,
  settingWords,
  toStaticManifest,
  type AiCanUse,
  type AppInfo,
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
  id: "sanctum.lamp",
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
      .meta(settingWords({ title: { en: "Bright", de: "Hell" } })),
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

async function lampHome(screenLanguage: boolean) {
  const { core } = await apart(lamp, { screenLanguage });
  await running(core, lamp.id);
  const maya = await claimed(core);
  const german = await post(
    core,
    "/api/places/home/update",
    { language: "de" },
    maya,
  );
  expect(german.statusCode).toBe(200);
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
      name: "Lampe",
      requests: [{ reason: "Kennt deine Räume." }],
      settings: { properties: { bright: { title: "Hell" } } },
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
    const { core, maya } = await lampHome(true);
    const live = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "en" }, maya);

    await expect
      .poll(() =>
        live.messages
          .filter((each) => each.type === "app")
          .map((each) => (each.app as AppInfo).name),
      )
      .toContain("Lamp");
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
});
