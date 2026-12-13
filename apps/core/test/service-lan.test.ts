import { toStaticManifest } from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";
import { checkManifest } from "../src/app-host/contract.js";
import { useCleanUps } from "./app-apart-support.js";
import { falls, id, version } from "./app-update-fixtures.js";
import { rowOf, running, stateOf, versions } from "./app-update-support.js";
import { claimed, post } from "./support.js";

useCleanUps();
const udp = "lan:udp:example";
const ipv6 = "lan:ipv6:example";
const multicast = "lan:multicast:example";
const build = (number: string, scopes: string[]) =>
  version(number, {
    permissions: ["services:example", ...scopes].map((id) => ({
      id,
      needed: true,
      reason: "Reach local devices.",
    })),
  });

it("checks service ownership again when reading a package", () => {
  const manifest = toStaticManifest(build("1.0.0", [udp, ipv6]));
  manifest.permissions[2]!.id = "lan:ipv6:other";
  expect(() => checkManifest(manifest)).toThrow(/services:other/);
});

it("waits for consent to expand a service, including a previously dropped scope", async () => {
  const home = await versions();
  const need = vi.spyOn(home.manager, "needService");
  const initial = await home.coreWith(build("1.0.0", [udp, ipv6]), {
    allowed: false,
  });
  await running(initial, id);
  const maya = await claimed(initial);
  expect(need).toHaveBeenCalledWith("example", id, ["udp", "ipv6"]);
  const core = await home.coreWith(build("2.0.0", [udp, ipv6, multicast]), {
    allowed: false,
  });
  await running(core, id);
  const waiting = stateOf(core, id).waiting!;
  expect(waiting.needs.map((p) => p.id)).toEqual([multicast]);
  expect(need).not.toHaveBeenCalledWith("example", id, [
    "udp",
    "ipv6",
    "multicast",
  ]);
  const allowed = await post(
    core,
    `/api/apps/${id}/update/allow`,
    { id: waiting.id },
    maya,
  );
  expect(allowed.statusCode).toBe(200);
  await expect.poll(() => stateOf(core, id).version).toBe("2.0.0");
  await running(core, id);
  expect(need).toHaveBeenCalledWith("example", id, [
    "udp",
    "ipv6",
    "multicast",
  ]);
  const less = await home.coreWith(build("3.0.0", [udp, ipv6]), {
    allowed: false,
  });
  await running(less, id);
  await vi.waitFor(() => expect(home.journal.size).toBe(0));
  const copy = await home.manager.keptAppCopy(id);
  expect(copy?.from.version).toBe("2.0.0");
  expect(await less.apps.goBackOption(id)).toBeNull();
  const back = await post(
    less,
    `/api/apps/${id}/go-back`,
    { id: copy!.id },
    maya,
  );
  expect(back.statusCode).toBe(409);
  expect(stateOf(less, id)).toMatchObject({
    version: "3.0.0",
    state: "running",
  });
  const again = await home.coreWith(build("4.0.0", [udp, ipv6, multicast]), {
    allowed: false,
  });
  await running(again, id);
  expect(stateOf(again, id).waiting?.needs.map((p) => p.id)).toEqual([
    multicast,
  ]);
});

it("retains the previous service scopes when a scope-reducing update fails", async () => {
  const home = await versions();
  const need = vi.spyOn(home.manager, "needService");
  const initial = await home.coreWith(build("1.0.0", [udp, ipv6, multicast]), {
    allowed: false,
  });
  await running(initial, id);
  need.mockClear();

  const core = await home.coreWith(
    { ...build("2.0.0", [udp, ipv6]), start: falls },
    { allowed: false },
  );

  await vi.waitFor(() => expect(rowOf(core)?.status).toBe("undone"));
  expect(rowOf(core)?.failure).toBe("failed_start");
  expect(stateOf(core, id)).toMatchObject({
    version: "1.0.0",
    state: "running",
  });
  expect(stateOf(core, id).permissions).toContain(multicast);
  expect(stateOf(core, id).waiting).toBeUndefined();
  expect(need).toHaveBeenCalledWith("example", id, ["udp", "ipv6"]);
  expect(need).toHaveBeenLastCalledWith("example", id, [
    "udp",
    "ipv6",
    "multicast",
  ]);
});

it("waits for confirmed shutdown and restarts only with all grants", async () => {
  const home = await versions();
  const need = vi.spyOn(home.manager, "needService");
  const core = await home.coreWith(build("1.0.0", [udp, ipv6, multicast]));
  await running(core, id);
  const maya = await claimed(core);
  const set = (permission: string, granted: boolean) =>
    post(
      core,
      `/api/apps/${id}/permissions/update`,
      { permission, granted },
      maya,
    );
  let finish!: () => void;
  const revoked = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const revoke = vi
    .spyOn(home.manager, "revokeService")
    .mockRejectedValueOnce(new Error("unconfirmed"))
    .mockReturnValueOnce(revoked);
  expect((await set(ipv6, false)).statusCode).not.toBe(200);
  expect(stateOf(core, id).permissions).toContain(ipv6);
  const result = set(ipv6, false);
  await expect.poll(() => revoke.mock.calls.length).toBe(2);
  expect(stateOf(core, id).permissions).toContain(ipv6);
  finish();
  expect((await result).statusCode).toBe(200);
  expect(stateOf(core, id).state).toBe("paused");
  need.mockClear();
  await set(udp, false);
  await set(ipv6, true);
  expect(need).not.toHaveBeenCalled();
  await set(udp, true);
  await running(core, id);
  expect(need).toHaveBeenCalledExactlyOnceWith("example", id, [
    "udp",
    "ipv6",
    "multicast",
  ]);
});

it("releases retained network access on startup when the app was turned off", async () => {
  const home = await versions();
  const app = build("1.0.0", [udp, ipv6, multicast]);
  const before = await home.coreWith(app, { allowed: false });
  await running(before, id);
  const maya = await claimed(before);
  const release = vi.spyOn(home.manager, "releaseService");
  const path = `/api/apps/${id}/off`;
  await post(before, path, { off: true }, maya);
  await vi.waitFor(() => expect(release).toHaveBeenCalledWith("example", id));
  release.mockClear();

  const need = vi.spyOn(home.manager, "needService");
  const core = await home.coreWith(app, { allowed: false });
  expect(stateOf(core, id).state).toBe("off");
  expect(stateOf(core, id).permissions).toEqual(
    expect.arrayContaining(["services:example", udp, ipv6, multicast]),
  );
  expect(release).toHaveBeenCalledWith("example", id);
  expect(need).not.toHaveBeenCalled();

  await post(core, path, { off: false }, maya);
  await running(core, id);
  expect(need).toHaveBeenCalledExactlyOnceWith("example", id, [
    "udp",
    "ipv6",
    "multicast",
  ]);
});

it("releases the network on Turn off and waits for that release before starting again", async () => {
  const home = await versions();
  const need = vi.spyOn(home.manager, "needService");
  const core = await home.coreWith(build("1.0.0", [udp, ipv6]));
  await running(core, id);
  const maya = await claimed(core);
  need.mockClear();
  let finish!: () => void;
  const stop = vi.spyOn(home.manager, "releaseService").mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  await post(core, `/api/apps/${id}/off`, { off: true }, maya);
  await expect.poll(() => stop.mock.calls.length).toBe(1);
  await post(core, `/api/apps/${id}/off`, { off: false }, maya);
  expect(need).not.toHaveBeenCalled();
  finish();
  await expect.poll(() => need.mock.calls.length).toBe(1);
  await running(core, id);
});
