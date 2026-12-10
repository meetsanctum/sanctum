import { controlPermission } from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";

import { call, connect } from "./agents-support.js";
import { lampsCore, settled } from "./devices-support.js";
import { post } from "./support.js";

// What must stay on, as a fridge, goes off from an AI agent only once the
// person who asked says yes: the agent asks first, and sends the command
// again confirmed. Turning it on asks nothing.

async function fridgeHome() {
  const { core, maya, plug } = await lampsCore();
  const token = maya.token;
  await post(
    core,
    "/api/devices/update",
    { id: plug, shownAs: "fridge" },
    {
      token,
    },
  );
  await post(
    core,
    "/api/agents/can-use/area",
    { id: controlPermission("switch"), on: true },
    { token },
  );
  const agent = core.auth.clients.createAgent({
    name: "Codex on the office Mac",
    platform: "macos",
    addedBy: { kind: "person", id: maya.person.id },
  });
  return { plug, client: await connect(core, agent.token) };
}

it("asks the agent to have the person say yes before turning it off", async () => {
  const { plug, client } = await fridgeHome();
  // Turning it on asks nothing.
  expect(
    await call(client, "device_command", {
      device: plug,
      capability: "power",
      command: { on: true },
    }),
  ).toMatchObject({ isError: false, content: { state: { on: true } } });
  await settled();

  const off = { device: plug, capability: "power", command: { on: false } };
  expect(await call(client, "device_command", off)).toEqual({
    isError: true,
    content: {
      error: "needs_confirmation",
      device: plug,
      message: expect.stringContaining(
        "is always on: ask the person whether to turn it off",
      ),
    },
  });

  expect(
    await call(client, "device_command", { ...off, confirmed: true }),
  ).toMatchObject({
    isError: false,
    content: { device: plug, before: { on: true }, state: { on: false } },
  });
});

it("tells the agent in the tool's description", async () => {
  const { client } = await fridgeHome();
  const { tools } = await client.listTools();
  const tool = tools.find((each) => each.name === "device_command")!;
  expect(tool.description).toContain(
    "A device that is always on, as a fridge, a freezer or a router, is turned off only with `confirmed: true`",
  );
  expect(tool.inputSchema.properties).toHaveProperty("confirmed");
});
