import { defineAction, defineApp } from "@meetsanctum/app-sdk";
import { z } from "zod";
import { describe, it, expect, vi } from "vitest";
import { ManagerRefusal } from "../src/manager.js";
import { fakeManager } from "./manager-support.js";
import { claimed, get, post, sharedClient, testCore } from "./support.js";

const url = "/api/system/zigbee-adapter";
const revision = "a".repeat(64);
const choice = {
  revision,
  path: "/dev/ttyUSB0",
  adapter: "zstack",
  replace: false,
};
const info = { revision, active: false, chosen: null, candidates: [] };

describe("Zigbee adapter settings", () => {
  it("checks the client and selection before asking the manager", async () => {
    const zigbeeAdapter = vi.fn().mockResolvedValue(info);
    const manager = { ...fakeManager().manager, zigbeeAdapter };
    const core = await testCore({ manager });
    const person = await claimed(core);
    const shared = sharedClient(core);
    expect((await post(core, url, choice)).statusCode).toBe(401);
    for (const body of [
      { ...choice, adapter: "other" },
      { ...choice, baudRate: 0 },
      { ...choice, replace: undefined },
      { ...choice, extra: 1 },
    ]) {
      expect((await post(core, url, body, person)).statusCode).toBe(400);
    }
    expect(zigbeeAdapter).not.toHaveBeenCalled();
    expect((await get(core, url, shared)).json()).toEqual(info);
    expect((await post(core, url, choice, shared)).statusCode).toBe(200);
    expect(zigbeeAdapter).toHaveBeenLastCalledWith(choice);
    zigbeeAdapter.mockRejectedValueOnce(new ManagerRefusal("changed", 409));
    expect((await post(core, url, choice, person)).statusCode).toBe(409);
  });
});

const chosen = {
  path: choice.path,
  label: "USB radio",
  adapter: choice.adapter,
};
const active = { ...info, active: true, chosen };
async function radio(tier: "read" | "write") {
  const run = vi.fn(async () => ({
    bridge: "online",
    broker: "connected",
    firmware: "8.0.2",
  }));
  const app = defineApp({
    id: "sanctum.example",
    name: "Example",
    version: "0.1.0",
    core: "^2.0.0",
    permissions: [{ id: "services:zigbee2mqtt", reason: "For the radio." }],
    events: [],
    actions: [
      defineAction({
        id: "zigbee.status",
        title: "Bridge status",
        tier,
        input: z.object({}),
        output: z.object({
          bridge: z.string(),
          broker: z.string(),
          firmware: z.string(),
        }),
        run,
      }),
    ],
  });
  const manager = {
    ...fakeManager().manager,
    zigbeeAdapter: vi.fn().mockResolvedValue(active),
  };
  const core = await testCore({ apps: [{ origin: "official", app }], manager });
  const client = await claimed(core);
  return { run, read: async () => (await get(core, url, client)).json() };
}

describe("the selected radio's status", () => {
  it("includes firmware only while the radio is connected, and keeps controls available after a failed read", async () => {
    const { run, read } = await radio("read");
    expect(await read()).toEqual({
      ...active,
      connection: "online",
      firmware: "8.0.2",
    });
    run.mockResolvedValueOnce({
      bridge: "online",
      broker: "disconnected",
      firmware: "8.0.2",
    });
    expect(await read()).toEqual({ ...active, connection: "offline" });
    run.mockRejectedValueOnce(new Error("No answer"));
    expect(await read()).toEqual(active);
  });
  it("never invokes a write action when reading adapter settings", async () => {
    const { run, read } = await radio("write");
    expect(await read()).toEqual(active);
    expect(run).not.toHaveBeenCalled();
  });
});
