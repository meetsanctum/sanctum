import {
  controlPermission,
  defineAction,
  defineApp,
} from "@meetsanctum/app-sdk";
import { expect } from "vitest";
import { z } from "zod";

import { connect } from "./agents-support.js";
import { devicesSeenBy, lampsCore, radio, settled } from "./devices-support.js";
import type { AppPackage } from "./runner-apps.js";
import { post } from "./support.js";

// Turns one light on, as an app's action that commands devices does.
const glow = defineAction({
  id: "example.glow",
  title: "Glow",
  tier: "write",
  input: z.object({
    device: z.string(),
    brightness: z.number().optional(),
  }),
  output: z.object({}),
  assistant: {
    starts: "on",
    description: "Turn one light on.",
    needs: [controlPermission("light")],
  },
  async run(ctx, input) {
    await ctx.devices.command({
      device: input.device,
      capability: "light",
      command: { on: true, brightness: input.brightness },
    });
    return {};
  },
});

export const examplePackage: AppPackage = {
  app: defineApp({
    id: "sanctum.example",
    name: "Example",
    version: "0.1.0",
    core: "^2.0.0",
    permissions: [
      {
        id: controlPermission("light"),
        reason: "To turn lights on.",
        needed: true,
      },
    ],
    actions: [glow],
    events: [],
  }),
  origin: "official",
};

export async function household(options?: Parameters<typeof lampsCore>[0]) {
  const home = await lampsCore({ ...options, apps: [examplePackage] });
  const { core, maya, lamp, plug } = home;
  const token = maya.token;
  await radio.add("lamp-2", "light", "Reading lamp");
  await settled();
  const reading = (await devicesSeenBy(core, token)).find(
    (device: { driverName: string }) => device.driverName === "Reading lamp",
  ).id as string;
  const living = (
    await post(
      core,
      "/api/places/rooms/add",
      { name: "Living room" },
      { token },
    )
  ).json().id as string;
  for (const id of [lamp, reading, plug]) {
    await post(core, "/api/devices/update", { id, roomId: living }, { token });
  }
  const agent = core.auth.clients.createAgent({
    name: "Codex on the office Mac",
    platform: "macos",
    addedBy: { kind: "person", id: maya.person.id },
  });
  const client = await connect(core, agent.token);
  const area = (id: string, on: boolean) =>
    post(core, "/api/agents/can-use/area", { id, on }, { token });
  const room = { kind: "room", id: living };
  return { ...home, token, living, room, reading, agent, client, area };
}

type Client = Awaited<ReturnType<typeof household>>["client"];

export async function call(
  client: Client,
  name: string,
  input: Record<string, unknown> = {},
) {
  const result = await client.callTool({ name, arguments: input });
  return {
    isError: result.isError === true,
    content: result.structuredContent as Record<string, unknown> & {
      change?: string;
      lights?: Record<string, unknown>[];
      changed?: Record<string, unknown>[];
    },
  };
}

export const done = expect.stringMatching(/^(sent|confirmed)$/);
