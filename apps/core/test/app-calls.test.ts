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
    presses: core.presses,
    firmware: core.firmware,
    problems: { report() {} },
    found: { report() {} },
    emit() {},
    entities: core.entities,
    agents: core.agentsCanUse,
    entityType: () => undefined,
    isTileType: () => false,
    homeLanguage: () => "en",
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
