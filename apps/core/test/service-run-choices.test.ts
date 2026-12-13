import { expect, it, vi } from "vitest";

import { createAppChoices } from "../src/app-host/choices.js";
import type { Gate } from "../src/app-host/gate.js";
import type { AppGrants } from "../src/app-host/grants.js";
import type { InstalledApp } from "../src/app-host/installed.js";
import { createLanPolicies, type LanManager } from "../src/app-host/lan.js";
import { createAppRunChoices } from "../src/app-host/run-choices.js";
import { createAppServices } from "../src/app-host/services.js";
import type { AppSettingsStore } from "../src/app-host/settings.js";
import type { Principal } from "../src/auth/clients.js";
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
      id: "sanctum.example",
      permissions: permissions.map((id) => ({ id, needed: true })),
    },
    granted: [...permissions],
    grantsRevision: 0,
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
    manager,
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

it("orders Turn off after a pending service request and before reacquiring it", async () => {
  const { entry, manager, need, choices, lan } = setup();
  const request = deferred();
  const release = deferred();
  entry.services.set(
    "example",
    request.promise.then(() => ({})),
  );
  const stop = vi
    .spyOn(manager, "releaseService")
    .mockReturnValueOnce(release.promise);
  choices.onOff(entry, true);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(2));
  expect(stop).not.toHaveBeenCalled();
  choices.onOff(entry, false);
  await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(4));
  expect(need).not.toHaveBeenCalled();
  request.resolve();
  await vi.waitFor(() =>
    expect(stop).toHaveBeenCalledWith("example", entry.app.id),
  );
  expect(need).not.toHaveBeenCalled();
  release.resolve();
  await vi.waitFor(() =>
    expect(need).toHaveBeenCalledExactlyOnceWith("example", entry.app.id, [
      "udp",
      "ipv6",
    ]),
  );
  lan.close();
});

it("restores service demand after successful and unconfirmed revocations settle", async () => {
  const { entry, held, need, revoke, policyWait, lan, reconcile, choices } =
    setup(["example", "other"]);
  const late = deferred();
  revoke.mockImplementation(async (name) => {
    if (name === "example") {
      await late.promise;
      held.delete(name);
    } else {
      held.delete(name);
      throw new Error("unconfirmed");
    }
  });
  const changing = choices.beforeOff(entry, "lan:ipv6:example");
  const failed = expect(changing).rejects.toThrow("unavailable");
  policyWait.resolve();
  await vi.waitFor(() => expect(revoke).toHaveBeenCalledTimes(2));
  expect(held.has("other")).toBe(false);
  expect(entry.services.has("other")).toBe(true);
  expect(need).not.toHaveBeenCalled();
  late.resolve();
  await failed;
  expect(entry.granted).toContain("lan:ipv6:example");
  expect([...held].sort()).toEqual(["example", "other"]);
  expect([...entry.services.keys()].sort()).toEqual(["example", "other"]);
  expect(need).toHaveBeenCalledTimes(2);
  for (const name of ["example", "other"])
    expect(need).toHaveBeenCalledWith(name, entry.app.id, ["udp", "ipv6"]);
  expect(reconcile).toHaveBeenCalledWith(entry, {
    restartFor: "its changed services",
  });
  lan.close();
});

function permissionChoices(
  fixture: ReturnType<typeof setup>,
  options: Pick<
    Parameters<typeof createAppChoices<InstalledApp>>[0],
    "onAllowUpdate"
  > = {},
) {
  const { entry, installed, choices } = fixture;
  let saved = [...entry.granted];
  const grants = {
    of: vi.fn(() => [...saved]),
    set: vi.fn<AppGrants["set"]>((_manifest, permission, granted, record) => {
      if (saved.includes(permission) === granted) return false;
      saved = granted
        ? [...saved, permission]
        : saved.filter((id) => id !== permission);
      record();
      return true;
    }),
  };
  const changing = createAppChoices({
    installed,
    ...choices,
    ...options,
    grants: grants as unknown as AppGrants,
    gate: { admit: vi.fn() } as unknown as Gate,
    record: vi.fn(),
    settings: {} as AppSettingsStore,
    settingsOf: () => ({}),
    eventsForApps: { permissions: vi.fn(), settings: vi.fn() },
    onRetryRoom: async () => {},
    log: vi.fn(),
  });
  return {
    grants,
    request: {
      principal: { client: { id: "test" } } as Principal,
      appId: entry.app.id,
      permission: "lan:ipv6:example",
      granted: false,
    },
    changing,
  };
}

it("restores service access and network policy after an unchanged failed permission save, then retries", async () => {
  const fixture = setup();
  const { entry, held, need, policyWait, lan, apply } = fixture;
  const { grants, changing, request } = permissionChoices(fixture);
  grants.set.mockImplementationOnce(() => {
    throw new Error("Database write failed");
  });
  policyWait.resolve();
  try {
    await expect(changing.setPermission(request)).rejects.toThrow(
      "Database write failed",
    );
    await vi.waitFor(() => expect(held.has("example")).toBe(true));
    expect(entry.services.has("example")).toBe(true);
    expect(entry.granted).toContain(request.permission);
    expect(need).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    expect(apply.mock.calls[1]![1]).toMatchObject({
      addresses: ["192.168.1.40"],
      ports: [6053],
    });
    await changing.setPermission(request);
    expect(entry.granted).not.toContain(request.permission);
    expect(held.has("example")).toBe(false);
    expect(entry.services.size).toBe(0);
  } finally {
    lan.close();
  }
});

it("restores network policy without restarting when a failed permission save affects no service", async () => {
  const fixture = setup([]);
  const { policyWait, lan, reconcile, apply } = fixture;
  const { grants, changing, request } = permissionChoices(fixture);
  grants.set.mockImplementationOnce(() => {
    throw new Error("Database write failed");
  });
  policyWait.resolve();
  try {
    await expect(
      changing.setPermission({ ...request, permission: "lan:tcp:6053" }),
    ).rejects.toThrow("Database write failed");
    expect(reconcile).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    expect(apply.mock.calls[1]![1]).toMatchObject({
      addresses: ["192.168.1.40"],
      ports: [6053],
    });
  } finally {
    lan.close();
  }
});

it("restores an ordinary service after a failed permission save", async () => {
  const fixture = setup();
  const { entry, held, need, policyWait, lan, reconcile } = fixture;
  entry.manifest.permissions = entry.manifest.permissions.filter(
    ({ id }) => !id.startsWith("lan:udp:") && !id.startsWith("lan:ipv6:"),
  );
  entry.granted = entry.manifest.permissions.map(({ id }) => id);
  const { grants, changing, request } = permissionChoices(fixture);
  grants.set.mockImplementationOnce(() => {
    throw new Error("Database write failed");
  });
  policyWait.resolve();
  try {
    await expect(
      changing.setPermission({ ...request, permission: "services:example" }),
    ).rejects.toThrow("Database write failed");
    expect(held.has("example")).toBe(true);
    expect(need).toHaveBeenCalledExactlyOnceWith("example", entry.app.id);
    expect(reconcile).toHaveBeenCalledWith(entry, {
      restartFor: "its changed services",
    });
  } finally {
    lan.close();
  }
});

it("restores service access after update approval grants another permission during a failed revocation", async () => {
  const fixture = setup();
  const { entry, held, need, policyWait, lan, revoke } = fixture;
  const added = "people.read";
  entry.manifest.permissions.push({
    id: added,
    needed: false,
    startsOn: false,
    asked: null,
    reason: "Show who lives here.",
  });
  const { grants, changing, request } = permissionChoices(fixture, {
    async onAllowUpdate(_entry, _id, effects) {
      grants.set(entry.manifest, added, true, effects.alongside);
      effects.applyGrants();
      return true;
    },
  });
  try {
    const taking = changing.setPermission(request);
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledOnce());
    await changing.allowUpdate({ ...request, id: "waiting-1" });
    expect(entry.granted).toContain(added);
    expect(entry.grantsRevision).toBe(1);
    grants.set.mockImplementationOnce(() => {
      throw new Error("Database write failed");
    });
    policyWait.resolve();
    await expect(taking).rejects.toThrow("Database write failed");
    expect(grants.of()).toEqual(entry.granted);
    expect(entry.granted).toContain(request.permission);
    await vi.waitFor(() => expect(held.has("example")).toBe(true));
    expect(need).toHaveBeenCalledOnce();
    await changing.setPermission(request);
    expect(entry.granted).not.toContain(request.permission);
    expect(entry.granted).toContain(added);
    expect(held.has("example")).toBe(false);
  } finally {
    lan.close();
  }
});

it.each(["committed", "unknown", "removed", "replaced"])(
  "keeps service access blocked after a failed permission save with a %s outcome",
  async (outcome) => {
    const fixture = setup();
    const { entry, installed, held, need, policyWait, lan, choices } = fixture;
    const { grants, changing, request } = permissionChoices(fixture);
    const set = grants.set.getMockImplementation()!;
    grants.set.mockImplementationOnce((...args) => {
      if (outcome === "committed") set(...args);
      if (outcome === "unknown")
        grants.of.mockImplementation(() => {
          throw new Error("Cannot read grants");
        });
      if (outcome === "removed") installed.delete(entry.app.id);
      if (outcome === "replaced") installed.set(entry.app.id, { ...entry });
      throw new Error("Database write failed");
    });
    policyWait.resolve();
    try {
      await expect(changing.setPermission(request)).rejects.toThrow(
        "Database write failed",
      );
      expect(held.has("example")).toBe(false);
      expect(need).not.toHaveBeenCalled();
      expect(entry.services.size).toBe(0);
      if (outcome === "committed" || outcome === "unknown") {
        choices.onOff(entry, true);
        await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(2));
        choices.onOff(entry, false);
        await vi.waitFor(() => expect(choices.offChangeOf(entry)).toBe(4));
        expect(need).not.toHaveBeenCalled();
      }
      if (outcome === "committed") {
        await changing.setPermission(request);
        expect(entry.granted).not.toContain(request.permission);
        expect(held.has("example")).toBe(false);
        // A successful retry clears the pending removal even if the save
        // already committed, so an explicit grant can request the service.
        await changing.setPermission({ ...request, granted: true });
        await vi.waitFor(() => expect(need).toHaveBeenCalledOnce());
      }
    } finally {
      lan.close();
    }
  },
);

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
