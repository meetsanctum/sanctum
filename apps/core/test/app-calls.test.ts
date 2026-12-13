import { assistantAppId, type ServiceConnection } from "@meetsanctum/app-sdk";
import { describe, expect, it, vi } from "vitest";

import { createCoreCalls } from "../src/app-host/calls.js";
import { testCore } from "./support.js";

async function callsFor(
  overrides: Partial<Parameters<typeof createCoreCalls>[0]>,
) {
  const core = await testCore();
  return createCoreCalls({
    appId: "test.driver",
    actor: { kind: "app", id: "test.driver" },
    permissions: () => [],
    permissionsRevision: () => 0,
    query: async () => ({}),
    ended: () => false,
    services: new Map(),
    people: core.people,
    places: core.places,
    devices: core.devices,
    deviceHistory: core.history,
    presses: core.presses,
    firmware: core.firmware,
    problems: { report() {} },
    found: { report() {} },
    emit() {},
    entities: core.entities,
    agents: core.agentsCanUse,
    entityType: () => undefined,
    isTileType: () => false,
    settings: () => ({}),
    net: async () => {
      throw new Error("No internet here");
    },
    watch: () => ({ signal: new AbortController().signal, done() {} }),
    pairing: () => core.pairing,
    secrets: { get: () => null, put() {}, remove() {} },
    models: { source: () => null },
    assistant: {
      canActFor: () => true,
      list: () => [],
      call: async () => ({
        text: "",
        isError: true,
        refusal: { code: "failed" },
      }),
    },
    host: async () => {
      throw new Error("not in this test");
    },
    log() {},
    ...overrides,
  });
}

describe("sensor history", () => {
  const query = {
    device: "test",
    capability: "temperature",
    period: "5m" as const,
    from: "2026-10-26T00:00:00Z",
    to: "2026-10-26T01:00:00Z",
  };
  it("checks both grants on every call and validates socket input", async () => {
    let granted = ["devices.read:sensor"];
    const calls = await callsFor({ permissions: () => granted });
    await expect(calls.historyStatistics(query)).rejects.toThrow(
      "history.read:sensor",
    );
    granted = ["history.read:sensor"];
    await expect(calls.historyStatistics(query)).rejects.toThrow(
      "devices.read:sensor",
    );
    granted.push("devices.read:sensor");
    await expect(
      calls.historyStatistics({ ...query, from: "bad" }),
    ).rejects.toThrow("Invalid sensor history query");
    await expect(calls.historyStatistics(query)).rejects.toMatchObject({
      code: "not_found",
    });
  });
  it("restricts the view to sensors even for an app that can read lights", async () => {
    const statistics = vi.fn().mockReturnValue({ kept: true, fields: {} });
    const calls = await callsFor({
      permissions: () => [
        "devices.read:sensor",
        "history.read:sensor",
        "devices.read:light",
      ],
      deviceHistory: { statistics },
    });
    await calls.historyStatistics(query);
    expect(statistics).toHaveBeenCalledWith(
      { kinds: new Set(["sensor"]) },
      { ...query, from: new Date(query.from), to: new Date(query.to) },
    );
  });
});

describe("service connections from ended contexts", () => {
  it.each([true, false])(
    "refuses credentials after the context ends (already ended: %s)",
    async (hasEndedBeforeRequest) => {
      let resolveConnection!: (connection: ServiceConnection) => void;
      const connection = new Promise<ServiceConnection>((resolve) => {
        resolveConnection = resolve;
      });
      let hasEnded = hasEndedBeforeRequest;
      const calls = await callsFor({
        permissions: () => ["services:mosquitto"],
        ended: () => hasEnded,
        services: new Map([["mosquitto", connection]]),
      });
      const requested = calls.serviceConnection("mosquitto");
      const refused = expect(requested).rejects.toThrow(/has ended/);
      hasEnded = true;
      resolveConnection({});
      await refused;
    },
  );
});

it("explains why a follow-up question with too few options is refused", async () => {
  const reply = vi.fn();
  const calls = await callsFor({
    appId: assistantAppId,
    actor: { kind: "user", id: "person" },
    protocol: 39,
    reply,
  });
  await expect(
    calls.replyRequest({
      text: "Which lamp?",
      ask: {
        question: "Which lamp?",
        several: false,
        options: [{ label: "Desk Lamp" }],
      },
    }),
  ).rejects.toThrow("2 to 5 labeled options");
  expect(reply).not.toHaveBeenCalled();
});

describe("the steps an Assistant lists", () => {
  const step = {
    kind: "action",
    does: "change",
    state: "done",
    text: "Turned off the Office lights",
  } as const;

  it("go with a reply from protocol 44, and are refused before it", async () => {
    const reply = vi.fn();
    const newer = await callsFor({
      appId: assistantAppId,
      actor: { kind: "user", id: "person" },
      protocol: 44,
      reply,
    });
    await newer.replyRequest({ text: "Done.", steps: [step] });
    expect(reply).toHaveBeenCalledWith({ text: "Done.", steps: [step] });

    const older = await callsFor({
      appId: assistantAppId,
      actor: { kind: "user", id: "person" },
      protocol: 43,
      reply,
    });
    await expect(
      older.replyRequest({ text: "Done.", steps: [step] }),
    ).rejects.toThrow("A reply needs text");
  });

  it("pass on as they go, checked", async () => {
    const progress = vi.fn();
    const calls = await callsFor({
      appId: assistantAppId,
      actor: { kind: "user", id: "person" },
      progress,
    });
    await calls.progressRequest([step, { kind: "thinking", state: "running" }]);
    expect(progress).toHaveBeenCalledWith([
      step,
      { kind: "thinking", state: "running" },
    ]);
    await expect(
      calls.progressRequest([{ ...step, text: "" }]),
    ).rejects.toThrow("Steps are a list");
    await expect(
      calls.progressRequest(Array.from({ length: 33 }, () => step)),
    ).rejects.toThrow("at most 32");
  });

  it("are for a request's call only", async () => {
    const calls = await callsFor({ appId: assistantAppId });
    await expect(calls.progressRequest([step])).rejects.toThrow(
      "answers no request",
    );
  });
});

describe("the outside temperature", () => {
  const query = {
    period: "hour" as const,
    from: "2026-10-26T00:00:00Z",
    to: "2026-10-26T06:00:00Z",
  };
  it("needs outside.read to read, and history.read:outside too for its past", async () => {
    let granted: string[] = [];
    const history = vi.fn().mockReturnValue({ parts: [] });
    const outside = { temperature: () => null, history };
    const calls = await callsFor({ permissions: () => granted, outside });
    await expect(calls.outsideTemperature()).rejects.toThrow("outside.read");
    granted = ["outside.read"];
    await expect(calls.outsideTemperature()).resolves.toBeNull();
    await expect(calls.outsideHistory(query)).rejects.toThrow(
      "history.read:outside",
    );
    granted.push("history.read:outside");
    await expect(
      calls.outsideHistory({ ...query, from: "bad" }),
    ).rejects.toThrow("Invalid outside temperature history query");
    await calls.outsideHistory(query);
    expect(history).toHaveBeenCalledExactlyOnceWith({
      period: "hour",
      from: new Date(query.from),
      to: new Date(query.to),
    });
  });
});
