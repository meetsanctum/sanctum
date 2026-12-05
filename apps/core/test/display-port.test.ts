import type {
  PairExchangeStarted,
  WallDisplays,
} from "@meetsanctum/auth-protocol";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { createCoreCertificates } from "../src/certificate.js";
import {
  displayOpenRoutes,
  isHomeAddress,
  isHostName,
} from "../src/display/rules.js";
import { ManagerRefusal } from "../src/manager.js";
import { testCa } from "./certificates.js";
import { fakeManager } from "./manager-support.js";
import { approve, device, lookUp } from "./pairing-support.js";
import {
  claimed,
  get,
  hostId,
  post,
  testCore,
  type TestCore,
} from "./support.js";

const displayAddress = "192.168.3.41";
const onDisplay = { display: true, remoteAddress: displayAddress };

// A wall display paired on the display port, approved on the household's
// own client: its client and token.
async function pairedDisplay(core: TestCore, approverToken: string) {
  const shown = await device(core, displayAddress, true);
  const lookedUp = await lookUp(core, approverToken, shown.code);
  expect(lookedUp.statusCode).toBe(200);
  const started = lookedUp.json<PairExchangeStarted>();
  await shown.answer();
  expect((await shown.bind()).statusCode).toBe(204);
  expect(
    (await approve(core, approverToken, started, "Office Display")).statusCode,
  ).toBe(204);
  const collected = (await shown.poll()).json();
  expect(collected.status).toBe("paired");
  return { shown, started, ...collected };
}

describe("the display port", () => {
  it("pairs a wall display there, whose token works there alone", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const display = await pairedDisplay(core, maya.token);

    expect(display.client).toMatchObject({
      name: "Office Display",
      kind: "shared",
      transport: "display",
    });
    const me = await get(core, "/api/auth/me", {
      ...onDisplay,
      token: display.token,
    });
    expect(me.statusCode).toBe(200);
    // Not on the core's own listener, and nobody else's token on the
    // display port.
    expect(
      (await get(core, "/api/auth/me", { token: display.token })).statusCode,
    ).toBe(401);
    expect(
      (await get(core, "/api/auth/me", { ...onDisplay, token: maya.token }))
        .statusCode,
    ).toBe(401);
    // The approver sees how it connects, and from where.
    const listed = await get(core, "/api/auth/clients", { token: maya.token });
    expect(
      listed.json().find(({ id }: { id: string }) => id === display.client.id),
    ).toMatchObject({ transport: "display" });
  });

  it("tells the approver a display connects without encryption, and from where", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const shown = await device(core, displayAddress, true);
    const started = (await lookUp(core, maya.token, shown.code)).json();
    await shown.answer();
    await shown.bind();
    const status = await post(core, "/api/auth/pair/exchange", started, {
      token: maya.token,
    });
    expect(status.json().request).toMatchObject({
      transport: "display",
      address: displayAddress,
    });
  });

  it("keeps a device's calls on the listener it asked on", async () => {
    const core = await testCore({ displayPort: 4140 });
    const shown = await device(core, displayAddress, true);
    const elsewhere = await post(core, "/api/auth/pair/poll", {
      deviceSecret: shown.deviceSecret,
    });
    expect(elsewhere.json()).toEqual({ error: "expired" });
  });

  it("binds a display without the pin, and holds the HTTPS listener to it", async () => {
    const certificates = createCoreCertificates({
      sign: (await testCa()).sign,
      log: () => undefined,
    });
    await certificates.first();
    const core = await testCore({ certificates, displayPort: 4140 });
    const maya = await claimed(core);

    // A display can't check the host CA's pin, so it binds none.
    const display = await pairedDisplay(core, maya.token);
    const unpinned = { hostId, homeId: core.homeId, pin: null };
    expect(
      await display.shown.confirms(
        display.token,
        display.confirmation,
        unpinned,
      ),
    ).toBe(true);

    // A device on the core's own listener that sees no pin is refused.
    const shown = await device(core);
    await lookUp(core, maya.token, shown.code);
    await shown.answer();
    const bound = await shown.bind(unpinned);
    expect(bound.json()).toEqual({ error: "channel_mismatch" });
  });

  it("keeps page tickets to the listener their client paired on", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const display = await pairedDisplay(core, maya.token);
    const issued = await post(core, "/api/pages/ticket", undefined, {
      ...onDisplay,
      token: display.token,
    });
    expect(issued.statusCode).toBe(200);
    const { ticket } = issued.json<{ ticket: string }>();
    expect(core.pages.tickets.holder(ticket, "display")).toBe(
      display.client.id,
    );
    expect(core.pages.tickets.holder(ticket, "pinned")).toBeNull();
  });

  it("answers only the home's own networks", async () => {
    const core = await testCore({ displayPort: 4140 });
    for (const remoteAddress of [
      "192.168.3.41",
      "10.0.0.5",
      "172.20.1.9",
      "::ffff:192.168.1.20",
      "fd12:3456::1",
    ]) {
      const health = await get(core, "/api/health", {
        display: true,
        remoteAddress,
      });
      expect(health.statusCode, remoteAddress).toBe(200);
    }
    for (const remoteAddress of ["203.0.113.9", "2001:db8::1", "100.64.0.1"]) {
      const health = await get(core, "/api/health", {
        display: true,
        remoteAddress,
      });
      expect(health.statusCode, remoteAddress).toBe(403);
    }
  });

  it("refuses a Host that names a web site, so no page reaches it by rebinding", async () => {
    const core = await testCore({ displayPort: 4140 });
    const with_ = (host: string) =>
      get(core, "/api/health", { ...onDisplay, headers: { host } });
    expect((await with_("192.168.1.152:4140")).statusCode).toBe(200);
    expect((await with_("sanctum.local:4140")).statusCode).toBe(200);
    expect((await with_("[fd12::1]:4140")).statusCode).toBe(200);
    expect((await with_("home.example:4140")).statusCode).toBe(421);
  });

  it("refuses claiming, password sign-in, invites and AI agents there", async () => {
    const core = await testCore({ displayPort: 4140 });
    for (const url of [
      "/api/auth/claim/start",
      "/api/auth/sign-in/start",
      "/api/auth/invites/redeem/start",
      "/api/auth/agents/collect",
      "/api/mcp",
    ]) {
      const refused = await post(core, url, {}, onDisplay);
      expect(refused.statusCode, url).toBe(404);
    }
    // While the core's own listener takes them.
    const claim = await post(core, "/api/auth/claim/start", {});
    expect(claim.statusCode).toBe(400);
  });

  it("opens nothing before a token but routes that exist", async () => {
    const core = await testCore({
      displayPort: 4140,
      clientDir: await mkdtemp(join(tmpdir(), "sanctum-shell-")),
    });
    await core.displayServer!.ready();
    const routes = new Set<string>();
    for (const route of displayOpenRoutes) {
      // Each is a route the display server has, by method and address.
      const found =
        core.displayServer!.hasRoute({ method: "GET", url: route }) ||
        core.displayServer!.hasRoute({ method: "POST", url: route });
      if (found) routes.add(route);
    }
    expect([...routes].sort()).toEqual([...displayOpenRoutes].sort());
  });

  it("serves the shell, keeping hashed files a year and sending gzip", async () => {
    const clientDir = await mkdtemp(join(tmpdir(), "sanctum-shell-"));
    await mkdir(join(clientDir, "assets"));
    const html = "<!doctype html><title>Sanctum</title>";
    const script = "console.log('shell');";
    await writeFile(join(clientDir, "index.html"), html);
    await writeFile(join(clientDir, "assets", "index-abc123.js"), script);
    await writeFile(
      join(clientDir, "assets", "index-abc123.js.gz"),
      gzipSync(script),
    );
    const core = await testCore({ displayPort: 4140, clientDir });

    const entry = await get(core, "/", onDisplay);
    expect(entry.statusCode).toBe(200);
    expect(entry.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(entry.headers["cache-control"]).toBe("no-cache");
    expect(entry.body).toBe(html);
    // A page of the shell's own loads the shell.
    expect((await get(core, "/settings/devices", onDisplay)).body).toBe(html);

    const zipped = await get(core, "/assets/index-abc123.js", {
      ...onDisplay,
      headers: { "accept-encoding": "gzip, deflate" },
    });
    expect(zipped.headers["content-encoding"]).toBe("gzip");
    expect(zipped.headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    const plain = await get(core, "/assets/index-abc123.js", onDisplay);
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.body).toBe(script);

    expect((await get(core, "/assets/missing.js", onDisplay)).statusCode).toBe(
      404,
    );
    expect((await get(core, "/../package.json", onDisplay)).statusCode).toBe(
      404,
    );
    expect((await get(core, "/api/nothing", onDisplay)).statusCode).toBe(404);
    // The core's own listener serves no shell: it asks for a token, as for
    // any address it doesn't have.
    expect((await get(core, "/")).statusCode).toBe(401);
  });

  it("lets app pages' frames be shown by its own shell alone", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const display = await pairedDisplay(core, maya.token);
    const { ticket } = (
      await post(core, "/api/pages/ticket", undefined, {
        ...onDisplay,
        token: display.token,
      })
    ).json<{ ticket: string }>();
    const page = await get(
      core,
      `/pages/${ticket}/apps/sanctum.example/0/`,
      onDisplay,
    );
    // No such page here, but the ticket opened the way to it.
    expect(page.statusCode).toBe(404);
    expect(core.pages.turnedAway(displayAddress)).toBe(false);
  });
});

// The activity log's entry for turning wall displays on.
async function displaysEntry(core: TestCore, token: string) {
  const page = (await get(core, "/api/activity", { token })).json<{
    entries: { action: string }[];
  }>();
  return page.entries.find(({ action }) => action === "displays.on");
}

describe("wall displays on or off", () => {
  it("says they're off, until the core serves the display port", async () => {
    const off = await testCore();
    const maya = await claimed(off);
    expect(
      (await get(off, "/api/displays", { token: maya.token })).json(),
    ).toEqual({ on: false, port: null } satisfies WallDisplays);

    const on = await testCore({ displayPort: 4140 });
    const shared = await claimed(on);
    expect(
      (await get(on, "/api/displays", { token: shared.token })).json(),
    ).toEqual({ on: true, port: 4140 } satisfies WallDisplays);
  });

  it("asks the manager, logs who turned them on and tells every client", async () => {
    const { manager, calls } = fakeManager();
    const core = await testCore({ manager });
    const maya = await claimed(core);
    const put = await core.server.inject({
      method: "PUT",
      url: "/api/displays",
      payload: { on: true },
      headers: { authorization: `Bearer ${maya.token}` },
    });
    expect(put.statusCode).toBe(202);
    expect(calls).toContain("PUT displays true");
    expect(await displaysEntry(core, maya.token)).toMatchObject({
      outcome: "ok",
    });
  });

  it("logs a refusal when another program holds the port", async () => {
    const { manager } = fakeManager();
    manager.setDisplays = async () => {
      throw new ManagerRefusal("HTTP 409: in use", 409, "port_taken");
    };
    const core = await testCore({ manager });
    const maya = await claimed(core);
    const put = await core.server.inject({
      method: "PUT",
      url: "/api/displays",
      payload: { on: true },
      headers: { authorization: `Bearer ${maya.token}` },
    });
    expect(put.statusCode).toBe(409);
    expect(put.json()).toEqual({ error: "port_taken" });
    expect(await displaysEntry(core, maya.token)).toMatchObject({
      outcome: "refused",
      reason: "port_taken",
    });
  });
});

describe("the display port's rules", () => {
  it("knows the home's own networks", () => {
    expect(isHomeAddress("192.168.1.20")).toBe(true);
    expect(isHomeAddress("::ffff:10.1.2.3")).toBe(true);
    expect(isHomeAddress("fe80::1")).toBe(true);
    expect(isHomeAddress("8.8.8.8")).toBe(false);
    expect(isHomeAddress("::ffff:8.8.8.8")).toBe(false);
    expect(isHomeAddress(undefined)).toBe(false);
  });

  it("takes an address or a .local name as the Host", () => {
    expect(isHostName("192.168.1.152")).toBe(true);
    expect(isHostName("[fd00::1]")).toBe(true);
    expect(isHostName("Sanctum.local")).toBe(true);
    expect(isHostName("localhost")).toBe(true);
    expect(isHostName("rebind.example")).toBe(false);
    expect(isHostName(undefined)).toBe(false);
  });
});
