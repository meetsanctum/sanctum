import { expect, it, vi } from "vitest";

import { command } from "./devices-support.js";
import { claimed, testCore } from "./support.js";

it("restricts media commands an app sends for an agent", async () => {
  const core = await testCore();
  const maya = await claimed(core);
  const driver = "sanctum.example";
  const { id: device } = core.devices.register(driver, {
    key: "player",
    name: "Player",
    type: "media-player",
    capabilities: [
      {
        id: "media",
        kind: "media",
        features: { power: true, volume: "level" },
      },
    ],
  });
  core.devices.report(driver, {
    key: "player",
    states: { media: { activity: "idle", on: true, volume: 30 } },
  });
  const deliver = vi.spyOn(core.apps, "deliver").mockResolvedValue(undefined);
  const agent = core.auth.clients.createAgent({
    name: "Office agent",
    platform: "macos",
    addedBy: { kind: "person", id: maya.person.id },
  });
  const actor = core.gate.admit(core.auth.clients.authenticate(agent.token)!, {
    tier: "write",
  });
  const send = (command: Record<string, unknown>) =>
    core.devices.command(
      actor,
      { device, capability: "media", command },
      {},
      driver,
    );

  await expect(send({ volume: 40 })).resolves.toMatchObject({
    kind: "media",
  });
  await expect(send({ on: false })).rejects.toMatchObject({
    code: "invalid_request",
  });
  expect(deliver).toHaveBeenCalledTimes(1);

  expect(
    (await command(core, maya.token, device, "media", { on: false }))
      .statusCode,
  ).toBe(200);
  expect(deliver).toHaveBeenCalledTimes(2);
});
