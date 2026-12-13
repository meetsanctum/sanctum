import { resolve } from "node:path";
import {
  createDriverCore,
  describeDriver,
  type DriverCore,
} from "@meetsanctum/app-testkit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMatterApp } from "../src/index.js";
import { candidates, nodeId } from "../src/protocol.js";
import { announcement, code, startServer } from "./server.js";

const migrationsFolder = resolve(import.meta.dirname, "../migrations");
const services = {};
let server: Awaited<ReturnType<typeof startServer>>;
async function setup() {
  server = await startServer();
  Object.assign(services, server.services);
}
async function found(core: DriverCore) {
  await core.until(() => core.found.length === 1, "plug shared");
  return core.found[0]!.key;
}
async function pair(core: DriverCore) {
  const key = await found(core);
  const attempt = await core.startAdd(key);
  expect(attempt.asks[0]?.kind).toBe("secret");
  expect(await attempt.answer({ code })).toEqual({ kind: "done" });
  return key;
}
describeDriver({
  app: createMatterApp(),
  kinds: ["switch"],
  services,
  migrationsFolder,
  setUp: setup,
  tearDown: () => server.stop(),
  add: (_kind, core) => pair(core),
  async unplug() {
    server.emit("node_updated", { ...server.node, available: false });
  },
});

describe("Sharing a plug", () => {
  let core: DriverCore;
  beforeEach(async () => {
    await setup();
    core = createDriverCore(createMatterApp({ retryMs: 20 }), {
      services,
      migrationsFolder,
    });
    await core.start();
  });
  afterEach(async () => {
    await core.stop();
    core.close();
    await server.stop();
    expect(core.refused).toEqual([]);
  });
  it("uses the selected discriminator and reports changes from the plug", async () => {
    const key = await pair(core);
    expect(server.calls).toContainEqual({
      command: "parse_onboarding_payload",
      args: { code: "34970112332" },
    });
    expect(server.calls).toContainEqual({
      command: "commission_on_network",
      args: {
        setup_pin_code: 20202021,
        filter_type: 2,
        filter: 3840,
        discovery_timeout_s: 15,
      },
    });
    expect(core.registered.get(key)).toMatchObject({
      type: "plug",
      model: "Smart Socket",
      manufacturer: "Example",
    });
    expect(core.latest(key, "switch")).toEqual({ on: false });
    server.emit("attribute_updated", [7, "3/6/0", true]);
    await core.until(
      () => core.latest(key, "switch")?.on === true,
      "physical change",
    );
    await core.command(key, "switch", "switch", { on: false });
    expect(server.calls).toContainEqual({
      command: "device_command",
      args: {
        node_id: 7,
        endpoint_id: 3,
        cluster_id: 6,
        command_name: "Off",
        payload: {},
        response_type: null,
      },
    });
    expect(core.latest(key, "switch")).toEqual({ on: false });
    await core.remove(key);
    expect(server.calls.at(-1)).toEqual({
      command: "remove_node",
      args: { node_id: 7 },
    });
  });
  it("does not commission after cancellation, expiry or a closed sharing window", async () => {
    const key = await found(core);
    expect(await (await core.startAdd(key)).cancel()).toMatchObject({
      why: "cancelled",
    });
    expect(await (await core.startAdd(key)).elapse(600000)).toMatchObject({
      why: "time",
    });
    const attempt = await core.startAdd(key);
    server.advertisements = [];
    expect(await attempt.answer({ code })).toEqual({
      kind: "refused",
      refusal: "changed",
    });
    expect(
      server.calls.some((c) => c.command === "commission_on_network"),
    ).toBe(false);
  });
  it("asks again for a malformed or rejected code and stores no secret", async () => {
    const attempt = await core.startAdd(await found(core));
    const wrong = {
      kind: "asking",
      refused: { question: "code", refusal: "wrong" },
    };
    expect(await attempt.answer({ code: "short" })).toMatchObject(wrong);
    server.reject = true;
    expect(await attempt.answer({ code })).toMatchObject(wrong);
    server.reject = false;
    expect(await attempt.answer({ code })).toEqual({ kind: "done" });
    expect(core.secrets.size).toBe(0);
  });
  it("reconciles a lost reply without resending the code", async () => {
    server.loseReply = true;
    const key = await found(core);
    const attempt = await core.startAdd(key);
    await attempt.answer({ code });
    await core.until(() => core.registered.has(key), "recovered");
    expect(
      server.calls.filter((c) => c.command === "commission_on_network"),
    ).toHaveLength(1);
  });
  it("keeps the binding over restart and refuses a different controller with a nearby fabric id", async () => {
    const key = await pair(core);
    await core.stop();
    server.node.attributes["3/6/0"] = true;
    await core.start();
    expect(core.latest(key, "switch")).toEqual({ on: true });
    server.fabric = "16907245679918201121";
    server.disconnect();
    await core.until(
      () =>
        server.calls.filter((c) => c.command === "start_listening").length ===
        3,
      "reconnected",
    );
    expect(core.availability.get(key)).toBe("offline");
    await expect(
      core.command(key, "switch", "switch", { on: false }),
    ).rejects.toThrow();
    await core.remove(key, true);
    expect(server.joined).toBe(true);
  });
  it("keeps a 64-bit node id exact across storage and readback", async () => {
    const id = "18446744065119617024";
    const { rawJSON } = JSON as JSON & { rawJSON: (value: string) => number };
    server.node.node_id = rawJSON(id);
    const key = await pair(core);
    await core.stop();
    await core.start();
    await core.command(key, "switch", "switch", { on: true });
    expect(server.wire.at(-1)).toContain('"node_id":' + id);
    expect(core.latest(key, "switch")).toEqual({ on: true });
    expect(nodeId.safeParse("18446744073709551614").success).toBe(false);
  });
  it("undoes a new membership when the interview reveals a bridge", async () => {
    server.node.is_bridge = true;
    const attempt = await core.startAdd(await found(core));
    expect(await attempt.answer({ code })).toEqual({
      kind: "refused",
      refusal: "unsupported",
    });
    expect(server.joined).toBe(false);
    expect(core.registered.size).toBe(0);
  });
});

it("omits ambiguous, unrelated and factory setup advertisements", () => {
  expect(
    candidates([
      announcement,
      { ...announcement, instance_name: "other" },
      { ...announcement, commissioning_mode: 1, long_discriminator: 200 },
      { ...announcement, device_type: 256, long_discriminator: 201 },
    ]).size,
  ).toBe(0);
});
