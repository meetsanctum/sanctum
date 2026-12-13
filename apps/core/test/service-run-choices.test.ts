import { expect, it, vi } from "vitest";

import type { InstalledApp } from "../src/app-host/installed.js";
import { createLanPolicies, type LanManager } from "../src/app-host/lan.js";
import { createAppRunChoices } from "../src/app-host/run-choices.js";
import { createAppServices } from "../src/app-host/services.js";
import { fakeManager } from "./manager-support.js";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(names = ["example"]) {
  const permissions = [
    ...names.flatMap((name) => [
      `services:${name}`,
      `lan:udp:${name}`,
      `lan:ipv6:${name}`,
    ]),
    "discover:mdns:_example._tcp",
    "lan:tcp:6053",
  ];
  const entry = {
    app: { id: "sanctum.example" },
    manifest: {
      permissions: permissions.map((id) => ({ id, needed: true })),
    },
    granted: [...permissions],
    origin: "official",
    apartIn: "1.0.0+test",
    off: false,
    services: new Map(),
    link: { isConnected: () => true },
    requests: { end: vi.fn(), revoke: vi.fn() },
  } as unknown as InstalledApp;
  const installed = new Map([[entry.app.id, entry]]);
  const { manager } = fakeManager();
  const held = new Set(names);
  const need = vi
    .spyOn(manager, "needService")
    .mockImplementation(async (name) => {
      held.add(name);
      return {};
    });
  const revoke = vi
    .spyOn(manager, "revokeService")
    .mockImplementation(async (name) => {
      held.delete(name);
    });
  const appServices = createAppServices({
    manager,
    timeoutMs: 1000,
    log: vi.fn(),
  });
  for (const name of names) entry.services.set(name, Promise.resolve({}));
  const policyWait = deferred();
  const apply = vi.fn(
    async (
      _app: string,
      policy: Parameters<LanManager["applyLanPolicy"]>[1],
    ) => {
      await policyWait.promise;
      return policy;
    },
  );
  const lan = createLanPolicies({
    core: "core",
    installed,
    manager: { applyLanPolicy: apply },
    sightings: () => [
      {
        service: "_example._tcp",
        name: "Device",
        host: "device.local",
        addresses: ["192.168.1.40"],
        port: 6053,
        txt: {},
      },
    ],
    onReach: vi.fn(),
    log: vi.fn(),
  });
  const initial = lan.starting(entry)!;
  lan.started(entry, initial, {
    ...initial,
    manager: "manager",
    holder: "holder",
  });
  const reconcile = vi.fn(async () => {});
  const choices = createAppRunChoices({
    installed,
    appServices,
    lan,
    reconcile,
    off: { set: vi.fn() },
    waiting: { forget: vi.fn() },
    presses: () => ({ endCaptures: vi.fn() }),
    syncDiscovery: vi.fn(),
    supervisor: { turnedOff: vi.fn(), restart: vi.fn(), renew: vi.fn() },
    startApart: vi.fn(),
    announce: vi.fn(),
    markDriverOffline: vi.fn(),
    log: vi.fn(),
  });
  return {
    entry,
    installed,
    held,
    need,
    revoke,
    policyWait,
    apply,
    lan,
    reconcile,
    choices,
  };
}

it("restores successfully revoked services only after every revocation settles", async () => {
  const { entry, held, need, revoke, policyWait, lan, reconcile, choices } =
    setup(["example", "other"]);
  const late = deferred();
  revoke.mockImplementation(async (name) => {
    if (name === "example") {
      await late.promise;
      held.delete(name);
    } else throw new Error("unconfirmed");
  });
  const changing = choices.beforeOff(entry, "lan:ipv6:example");
  const failed = expect(changing).rejects.toThrow("unavailable");
  policyWait.resolve();
  await vi.waitFor(() => expect(revoke).toHaveBeenCalledTimes(2));
  expect(need).not.toHaveBeenCalled();
  late.resolve();
  await failed;
  expect(entry.granted).toContain("lan:ipv6:example");
  expect([...held].sort()).toEqual(["example", "other"]);
  expect([...entry.services.keys()].sort()).toEqual(["example", "other"]);
  expect(need).toHaveBeenCalledExactlyOnceWith("example", entry.app.id, [
    "udp",
    "ipv6",
  ]);
  expect(reconcile).toHaveBeenCalledWith(entry, {
    restartFor: "its changed services",
  });
  lan.close();
});

it("restores a service when policy confirmation fails before its revocation ends", async () => {
  const { entry, held, need, revoke, policyWait, apply, lan, choices } =
    setup();
  const late = deferred();
  revoke.mockImplementation(async (name) => {
    await late.promise;
    held.delete(name);
  });
  const changing = choices.beforeOff(entry, "lan:ipv6:example");
  const failed = expect(changing).rejects.toThrow("unconfirmed");
  await vi.waitFor(() => expect(apply).toHaveBeenCalledOnce());
  policyWait.reject(new Error("unconfirmed"));
  expect(need).not.toHaveBeenCalled();
  late.resolve();
  await failed;
  expect(held.has("example")).toBe(true);
  expect(need).toHaveBeenCalledOnce();
  lan.close();
});

it("does not restore services for an app removed while revocation fails", async () => {
  const { entry, installed, need, revoke, policyWait, lan, choices } = setup();
  const late = deferred();
  revoke.mockImplementation(() => late.promise);
  const failed = expect(
    choices.beforeOff(entry, "lan:ipv6:example"),
  ).rejects.toThrow();
  installed.delete(entry.app.id);
  policyWait.resolve();
  late.reject(new Error("unconfirmed"));
  await failed;
  expect(need).not.toHaveBeenCalled();
  lan.close();
});

it("keeps service access blocked through policy confirmation and the grant update", async () => {
  const { entry, held, need, apply, policyWait, lan, choices } = setup();
  const changing = choices.beforeOff(entry, "lan:ipv6:example");
  await vi.waitFor(() => expect(entry.services.size).toBe(0));
  expect(apply).toHaveBeenCalledOnce();
  expect(entry.granted).toContain("lan:ipv6:example");
  choices.onOff(entry, true);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(2));
  choices.onOff(entry, false);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(4));
  expect(need).not.toHaveBeenCalled();
  policyWait.resolve();
  await changing;
  // The external changes have settled, but the grant has not committed yet.
  choices.onOff(entry, true);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(6));
  choices.onOff(entry, false);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(8));
  expect(need).not.toHaveBeenCalled();
  entry.granted = entry.granted.filter((id) => id !== "lan:ipv6:example");
  choices.onPermission(entry, "lan:ipv6:example", false);
  expect(held.has("example")).toBe(false);
  expect(entry.services.size).toBe(0);
  entry.granted.push("lan:ipv6:example");
  choices.onPermission(entry, "lan:ipv6:example", true);
  await vi.waitFor(() => expect(need).toHaveBeenCalledOnce());
  lan.close();
});
