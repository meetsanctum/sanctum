import { resolve } from "node:path";
import type { AppContext } from "@meetsanctum/app-sdk";
import {
  createDriverCore,
  describeDriver,
  type DriverCore,
} from "@meetsanctum/app-testkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  let app: ReturnType<typeof createMatterApp>;
  let options: { retryMs: number; scanMs?: number };
  beforeEach(async () => {
    await setup();
    options = { retryMs: 20 };
    app = createMatterApp(options);
    core = createDriverCore(app, {
      services,
      migrationsFolder,
    });
    await core.start();
  });
  afterEach(async () => {
    await core.stop();
    core.close();
    await server.stop();
    vi.restoreAllMocks();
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
    const cancelled = await core.startAdd(key);
    expect(await cancelled.cancel()).toMatchObject({
      why: "cancelled",
    });
    const late = (attempt: string) =>
      app.driver!.add!({} as AppContext, { key, attempt, answers: { code } });
    expect(await late(cancelled.id)).toEqual({
      refused: { refusal: "changed" },
    });
    const expired = await core.startAdd(key);
    expect(await expired.elapse(600000)).toMatchObject({
      why: "time",
    });
    expect(await late(expired.id)).toEqual({ refused: { refusal: "changed" } });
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
  it.each([1000, 181000])(
    "recovers a pending commission after restarting %i ms later",
    async (delay) => {
      const key = await found(core);
      // Keep reconnection from recovering the in-memory record before stopping.
      options.retryMs = 600000;
      const now = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(now);
      server.loseReply = true;
      const attempt = await core.startAdd(key);
      await attempt.answer({ code });
      await core.stop();
      expect(core.registered.has(key)).toBe(false);
      clock.mockReturnValue(now + delay);

      await core.start();

      expect(core.registered.has(key)).toBe(true);
      expect(core.latest(key, "switch")).toEqual({ on: false });
      expect(
        server.calls.filter((c) => c.command === "commission_on_network"),
      ).toHaveLength(1);
      await core.remove(key);
      expect(server.joined).toBe(false);
    },
  );
  it("applies a readback before a following switch event", async () => {
    const key = await pair(core);
    const before = core.reports.length;
    server.readbackEvent = true;

    await core.command(key, "switch", "switch", { on: false });
    await core.until(
      () => core.reports.length >= before + 2,
      "readback and event",
    );

    expect(
      core.reports.slice(before).map((report) => report.states.switch?.on),
    ).toEqual([false, true]);
    expect(core.latest(key, "switch")).toEqual({ on: true });
  });
  it.each(["state", "descriptor", "offline"])(
    "keeps a recovered plug with missing %s pending until its interview completes",
    async (missing) => {
      options.retryMs = 600000;
      server.loseReply = true;
      if (missing === "state") delete server.node.attributes["3/6/0"];
      if (missing === "descriptor") delete server.node.attributes["3/29/0"];
      if (missing === "offline") server.node.available = false;
      const key = await found(core);
      const attempt = await core.startAdd(key);
      await attempt.answer({ code });
      await core.stop();

      await core.start();

      expect(core.registered.has(key)).toBe(false);
      expect(server.joined).toBe(true);
      expect(server.calls.some((c) => c.command === "remove_node")).toBe(false);
      server.node.attributes["3/6/0"] = true;
      server.node.attributes["3/29/0"] = [{ "0": 266, "1": 1 }];
      server.node.available = true;
      server.emit("node_updated", server.node);
      await core.until(() => core.registered.has(key), "interview completed");
      expect(core.latest(key, "switch")).toEqual({ on: true });
      expect(server.calls.some((c) => c.command === "remove_node")).toBe(false);
      expect(
        server.calls.filter((c) => c.command === "commission_on_network"),
      ).toHaveLength(1);
    },
  );
  it("keeps an incomplete commission reply until its state arrives", async () => {
    delete server.node.attributes["3/6/0"];
    const key = await found(core);
    const attempt = await core.startAdd(key);
    expect(await attempt.answer({ code })).toEqual({
      kind: "refused",
      refusal: "failed",
    });
    expect(server.joined).toBe(true);
    expect(core.registered.has(key)).toBe(false);

    server.emit("attribute_updated", [7, "3/6/0", true]);

    await core.until(() => core.registered.has(key), "state received");
    expect(core.latest(key, "switch")).toEqual({ on: true });
    expect(server.calls.some((c) => c.command === "remove_node")).toBe(false);
  });
  it("starts saved plugs when rollback is refused and expires cleanup retries", async () => {
    const savedKey = await pair(core);
    server.savedNodes.push(structuredClone(server.node));
    await core.stop();
    server.node.node_id = 8;
    server.node.is_bridge = true;
    server.joined = false;
    server.advertisements = [{ ...announcement, instance_name: "NEW" }];
    options.retryMs = 600000;
    options.scanMs = 20;
    await core.start();
    const key = await found(core);
    const attempt = await core.startAdd(key);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    server.loseReply = true;
    server.rejectRemoval = true;
    await attempt.answer({ code });
    await core.stop();

    await core.start();
    await core.command(savedKey, "switch", "switch", { on: true });
    expect(core.latest(savedKey, "switch")).toEqual({ on: true });
    expect(core.registered.has(key)).toBe(false);
    expect(server.joined).toBe(true);
    await core.stop();
    const beforeExpiry = server.calls.filter(
      (c) => c.command === "remove_node",
    );
    expect(beforeExpiry.length).toBeGreaterThan(0);
    expect(beforeExpiry.every((c) => c.args.node_id === 8)).toBe(true);
    clock.mockReturnValue(now + 181000);
    await core.start();
    await core.command(savedKey, "switch", "switch", { on: false });
    expect(core.latest(savedKey, "switch")).toEqual({ on: false });
    const removals = server.calls.filter((c) => c.command === "remove_node");
    expect(removals).toHaveLength(beforeExpiry.length + 1);
    expect(removals.every((c) => c.args.node_id === 8)).toBe(true);
    const scans = server.calls.filter(
      (c) => c.command === "discover_commissionable_nodes",
    ).length;
    await core.until(
      () =>
        server.calls.filter(
          (c) => c.command === "discover_commissionable_nodes",
        ).length >=
        scans + 2,
      "discovery continues after cleanup expires",
    );
    await core.stop();
    await core.start();
    expect(
      server.calls.filter((c) => c.command === "remove_node"),
    ).toHaveLength(removals.length);
  });
  it("removes an unsupported membership recovered after a lost reply", async () => {
    server.node.is_bridge = true;
    server.loseReply = true;
    const key = await found(core);
    const attempt = await core.startAdd(key);
    await attempt.answer({ code });

    await core.until(
      () =>
        !server.joined &&
        server.calls.filter(
          (c) => c.command === "discover_commissionable_nodes",
        ).length >= 3,
      "unsupported membership removed and discovery resumed",
    );

    expect(server.calls).toContainEqual({
      command: "remove_node",
      args: { node_id: 7 },
    });
    expect(core.registered.size).toBe(0);
    server.loseReply = false;
    server.node.is_bridge = false;
    server.advertisements = [announcement];
    await core.stop();
    await core.start();
    await pair(core);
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
