import type {
  PairExchangeStarted,
  WallDisplays,
} from "@meetsanctum/auth-protocol";
import { defineApp } from "@meetsanctum/app-sdk";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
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
import { digestOf } from "../src/pages/files.js";
import { testCa } from "./certificates.js";
import { openLive, settled } from "./devices-support.js";
import { fakeManager } from "./manager-support.js";
import { approve, device, lookUp } from "./pairing-support.js";
import {
  claimed,
  get,
  hostId,
  post,
  sharedClient,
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

// Upgrade through the listener's own hooks, including its source and Host rules.
async function liveOn(core: TestCore, display: boolean, token: string) {
  const server = display ? core.displayServer! : core.server;
  await server.ready();
  const source = new Socket();
  Object.defineProperty(source, "remoteAddress", { value: displayAddress });
  const socket = await server.injectWS("/api/live", {
    socket: source,
    headers: { host: "localhost" },
  });
  const messages: { type: string; [field: string]: unknown }[] = [];
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    socket.on("close", (code, reason) =>
      resolve({ code, reason: reason.toString() }),
    ),
  );
  const ready = new Promise<boolean>((resolve) =>
    socket.on("message", (data) => {
      const message = JSON.parse(String(data));
      messages.push(message);
      if (message.type === "ready") resolve(true);
    }),
  );
  socket.send(JSON.stringify({ type: "auth", token }));
  const authenticated = await Promise.race([ready, closed.then(() => false)]);
  return { socket, messages, closed, authenticated };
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
      address: displayAddress,
    });
    // The approver sees the address saved by pairing, before the display
    // makes an authenticated request that could update it.
    const listed = async () =>
      (await get(core, "/api/auth/clients", { token: maya.token }))
        .json()
        .find(({ id }: { id: string }) => id === display.client.id);
    expect(await listed()).toMatchObject({
      transport: "display",
      address: displayAddress,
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
    // A display the router gave a new address keeps working, and the list
    // follows it; a mapped IPv4 address comes out plain.
    const moved = await get(core, "/api/auth/me", {
      display: true,
      remoteAddress: "::ffff:192.168.3.77",
      token: display.token,
    });
    expect(moved.statusCode).toBe(200);
    expect(await listed()).toMatchObject({ address: "192.168.3.77" });
    // Other clients' addresses aren't kept.
    expect(
      (await get(core, "/api/auth/clients", { token: maya.token }))
        .json()
        .find(({ id }: { id: string }) => id !== display.client.id),
    ).toMatchObject({ address: null });
  });

  it("says it's the display port, and gives the shell the core's version", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const status = await get(core, "/api/auth/status", onDisplay);
    expect(status.json()).toMatchObject({ claimed: true, display: true });
    expect((await get(core, "/api/auth/status")).json()).not.toHaveProperty(
      "display",
    );

    const display = await pairedDisplay(core, maya.token);
    const watching = await liveOn(core, true, display.token);
    try {
      const { version } = (await get(core, "/api/health")).json();
      expect(watching.messages[0]).toEqual({ type: "ready", version });
    } finally {
      watching.socket.terminate();
    }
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

  it("authenticates display WebSockets only there and sends live changes", async () => {
    const core = await testCore({ displayPort: 4140 });
    const maya = await claimed(core);
    const display = await pairedDisplay(core, maya.token);
    const watching = await liveOn(core, true, display.token);
    expect(watching.authenticated).toBe(true);
    try {
      const added = await post(
        core,
        "/api/places/rooms/add",
        {
          name: "Office",
        },
        { token: maya.token },
      );
      expect(added.statusCode).toBe(200);
      await settled();
      expect(watching.messages).toContainEqual(
        expect.objectContaining({
          type: "places",
          places: expect.objectContaining({
            rooms: expect.arrayContaining([
              expect.objectContaining({ name: "Office" }),
            ]),
          }),
        }),
      );

      for (const [onDisplay, token] of [
        [false, display.token],
        [true, maya.token],
      ] as const) {
        const refused = await liveOn(core, onDisplay, token);
        expect(refused.authenticated).toBe(false);
        expect(await refused.closed).toEqual({
          code: 4401,
          reason: "invalid_client_token",
        });
        expect(refused.messages).toEqual([]);
      }
    } finally {
      watching.socket.terminate();
    }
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
      homeAssistantPort: 8123,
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
    await writeFile(join(clientDir, "index.html.gz"), gzipSync(html));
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
    // Every HTML path refuses framing, including gzip and shell routes.
    for (const path of ["/", "/index.html", "/settings/devices"]) {
      for (const encoding of ["identity", "gzip"]) {
        const page = await get(core, path, {
          ...onDisplay,
          headers: { "accept-encoding": encoding },
        });
        expect(page.statusCode).toBe(200);
        expect(page.headers["content-security-policy"]).toBe(
          "frame-ancestors 'none'",
        );
        expect(page.headers["x-frame-options"]).toBe("DENY");
        if (encoding === "identity") expect(page.body).toBe(html);
        else expect(page.headers["content-encoding"]).toBe("gzip");
      }
    }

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

    for (const [encoding, compressed] of [
      ["gzip;q=0, identity", false],
      ["gzip;q=0.000, identity", false],
      ["*;q=1, gzip;q=0", false],
      ["gzip;q=0, *;q=1", false],
      ["*;q=0, identity", false],
      ["deflate, identity", false],
      ["gzip;q=0.5, identity", true],
      ["GZIP;Q=1.000, identity", true],
      ["*;q=0.5", true],
      ["*;q=0, gzip;q=1", true],
    ] as const) {
      const asset = await get(core, "/assets/index-abc123.js", {
        ...onDisplay,
        headers: { "accept-encoding": encoding },
      });
      expect(asset.statusCode).toBe(200);
      expect(asset.headers["content-encoding"]).toBe(
        compressed ? "gzip" : undefined,
      );
      expect(asset.rawPayload).toEqual(
        compressed ? gzipSync(script) : Buffer.from(script),
      );
    }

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

  it("lets app pages' frames be shown by its own shell alone", async ({
    onTestFinished,
  }) => {
    const kitDir = await mkdtemp(join(tmpdir(), "sanctum-display-kit-"));
    onTestFinished(() => rm(kitDir, { recursive: true, force: true }));
    const filesIn = async (dir: string, files: Record<string, string>) => {
      await mkdir(dir, { recursive: true });
      const listed: Record<string, { size: number; sha256: string }> = {};
      for (const [name, body] of Object.entries(files)) {
        await writeFile(join(dir, name), body);
        listed[name] = {
          size: Buffer.byteLength(body),
          sha256: createHash("sha256").update(body).digest("hex"),
        };
      }
      return { files: listed, digest: digestOf(Object.entries(listed)) };
    };
    const kit = await filesIn(kitDir, {
      "ui-sdk.js": "export const startFrame = () => {};",
      "kit.css": ":root{color:black}",
    });
    await writeFile(
      join(kitDir, "kit.json"),
      JSON.stringify({
        version: "0.1.0",
        bridge: 1,
        digest: kit.digest,
        stylesheet: "kit.css",
        imports: { "@meetsanctum/ui-sdk": "ui-sdk.js" },
      }),
    );
    const core = await testCore({
      displayPort: 4140,
      kitDir,
      apps: [
        {
          origin: "official",
          app: defineApp({
            id: "sanctum.example",
            name: "Example",
            version: "1.0.0",
            core: "^2.0.0",
            permissions: [],
            actions: [],
            events: [],
          }),
        },
      ],
    });
    const pagesDir = join(
      core.dataDir,
      "no-packages/sanctum.example/1.0.0+test/pages",
    );
    const pages = await filesIn(pagesDir, {
      "index.js": "export default () => null;",
    });
    await writeFile(
      join(pagesDir, "pages.json"),
      JSON.stringify({
        ...pages,
        kit: "0.1.0",
        entry: "index.js",
      }),
    );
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
      `/pages/${ticket}/apps/sanctum.example/${pages.digest}/`,
      onDisplay,
    );
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]?.split("; ")).toContain(
      "frame-ancestors 'self'",
    );
    expect(page.body).toContain(`<title>Example</title>`);
    for (const path of [
      `/pages/${ticket}/apps/sanctum.example/${pages.digest}/`,
      `/pages/${ticket}/apps/sanctum.example/${pages.digest}/index.js`,
      `/pages/${ticket}/kit/${kit.digest}/ui-sdk.js`,
      `/pages/${ticket}/kit/${kit.digest}/kit.css`,
    ]) {
      expect((await get(core, path, onDisplay)).statusCode).toBe(200);
      expect((await get(core, path)).statusCode).toBe(404);
    }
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
    ).toEqual({
      on: false,
      port: null,
      homeAssistantPort: null,
    } satisfies WallDisplays);

    const on = await testCore({ displayPort: 4140 });
    const shared = await claimed(on);
    expect(
      (await get(on, "/api/displays", { token: shared.token })).json(),
    ).toEqual({
      on: true,
      port: 4140,
      homeAssistantPort: null,
    } satisfies WallDisplays);

    const assisted = await testCore({
      displayPort: 4140,
      homeAssistantPort: 8123,
    });
    const third = await claimed(assisted);
    expect(
      (await get(assisted, "/api/displays", { token: third.token })).json(),
    ).toEqual({
      on: true,
      port: 4140,
      homeAssistantPort: 8123,
    } satisfies WallDisplays);
  });

  it.each([true, false])(
    "asks the manager and tells every client when displays become %s",
    async (on) => {
      const { manager, calls } = fakeManager();
      const core = await testCore({
        manager,
        ...(!on && { displayPort: 4140 }),
      });
      const maya = await claimed(core);
      const personal = await openLive(core, maya.token);
      const shared = await openLive(core, sharedClient(core).token);
      const display = on ? undefined : await pairedDisplay(core, maya.token);
      const wall = display
        ? await liveOn(core, true, display.token)
        : undefined;
      if (wall) expect(wall.authenticated).toBe(true);
      try {
        const put = await core.server.inject({
          method: "PUT",
          url: "/api/displays",
          payload: { on },
          headers: { authorization: `Bearer ${maya.token}` },
        });
        expect(put.statusCode).toBe(202);
        expect(calls).toContain(`PUT displays ${on}`);
        const entries = (
          await get(core, "/api/activity", { token: maya.token })
        ).json().entries;
        expect(
          entries.find(
            (entry: { action: string }) =>
              entry.action === `displays.${on ? "on" : "off"}`,
          ),
        ).toMatchObject({
          outcome: "ok",
        });
        await settled();
        for (const watching of [personal, shared, ...(wall ? [wall] : [])]) {
          expect(
            watching.messages.filter(({ type }) => type === "system"),
          ).toEqual([{ type: "system", going: "restart" }]);
        }
      } finally {
        personal.socket.terminate();
        shared.socket.terminate();
        wall?.socket.terminate();
      }
    },
  );

  it("logs a refusal when another program holds the port", async () => {
    const { manager } = fakeManager();
    manager.setDisplays = async () => {
      throw new ManagerRefusal("HTTP 409: in use", 409, "port_taken");
    };
    const core = await testCore({ manager });
    const maya = await claimed(core);
    const watching = await openLive(core, maya.token);
    try {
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
      await settled();
      expect(watching.messages.filter(({ type }) => type === "system")).toEqual(
        [],
      );
    } finally {
      watching.socket.terminate();
    }
  });

  it.each([true, false])(
    "sends no restart notice when displays stay %s",
    async (on) => {
      const { manager } = fakeManager();
      const core = await testCore({
        manager,
        ...(on && { displayPort: 4140 }),
      });
      const maya = await claimed(core);
      const watching = await openLive(core, maya.token);
      try {
        const put = await core.server.inject({
          method: "PUT",
          url: "/api/displays",
          payload: { on },
          headers: { authorization: `Bearer ${maya.token}` },
        });
        expect(put.statusCode).toBe(202);
        await settled();
        expect(
          watching.messages.filter(({ type }) => type === "system"),
        ).toEqual([]);
      } finally {
        watching.socket.terminate();
      }
    },
  );
});

// The activity log's actions, newest first.
async function actions(core: TestCore, token: string) {
  const page = (await get(core, "/api/activity", { token })).json<{
    entries: { action: string; outcome: string; reason?: string }[];
  }>();
  return page.entries.filter(({ action }) => action.startsWith("displays."));
}

async function putDisplays(core: TestCore, token: string, payload: object) {
  return core.server.inject({
    method: "PUT",
    url: "/api/displays",
    payload,
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("Home Assistant compatibility", () => {
  it("turns on with displays on, restarting the core, and says so in the activity log", async () => {
    const { manager, calls } = fakeManager();
    const core = await testCore({ manager, displayPort: 4140 });
    const maya = await claimed(core);
    const watching = await openLive(core, maya.token);
    try {
      const put = await putDisplays(core, maya.token, {
        on: true,
        homeAssistant: true,
      });
      expect(put.statusCode).toBe(202);
      expect(calls).toContain("PUT displays true with Home Assistant");
      expect(await actions(core, maya.token)).toMatchObject([
        { action: "displays.home-assistant.on", outcome: "ok" },
      ]);
      await settled();
      expect(watching.messages.filter(({ type }) => type === "system")).toEqual(
        [{ type: "system", going: "restart" }],
      );
    } finally {
      watching.socket.terminate();
    }
  });

  it("stays on when displays are set without it, and goes off with them", async () => {
    const { manager, calls } = fakeManager();
    const core = await testCore({
      manager,
      displayPort: 4140,
      homeAssistantPort: 8123,
    });
    const maya = await claimed(core);
    const watching = await openLive(core, maya.token);
    try {
      expect(
        (await putDisplays(core, maya.token, { on: true })).statusCode,
      ).toBe(202);
      expect(calls).toContain("PUT displays true with Home Assistant");
      await settled();
      // Nothing changed, so nothing restarts.
      expect(watching.messages.filter(({ type }) => type === "system")).toEqual(
        [],
      );

      expect(
        (
          await putDisplays(core, maya.token, {
            on: false,
            homeAssistant: true,
          })
        ).statusCode,
      ).toBe(202);
      expect(calls).toContain("PUT displays false");
      expect((await actions(core, maya.token))[0]).toMatchObject({
        action: "displays.off",
        outcome: "ok",
      });

      expect(
        (
          await putDisplays(core, maya.token, {
            on: true,
            homeAssistant: false,
          })
        ).statusCode,
      ).toBe(202);
      expect((await actions(core, maya.token))[0]).toMatchObject({
        action: "displays.home-assistant.off",
      });
    } finally {
      watching.socket.terminate();
    }
  });

  it("logs a refusal when another program holds Home Assistant's port", async () => {
    const { manager } = fakeManager();
    manager.setDisplays = async () => {
      throw new ManagerRefusal(
        "HTTP 409: in use",
        409,
        "home_assistant_port_taken",
      );
    };
    const core = await testCore({ manager, displayPort: 4140 });
    const maya = await claimed(core);
    const put = await putDisplays(core, maya.token, {
      on: true,
      homeAssistant: true,
    });
    expect(put.statusCode).toBe(409);
    expect(put.json()).toEqual({ error: "home_assistant_port_taken" });
    expect(await actions(core, maya.token)).toMatchObject([
      {
        action: "displays.home-assistant.on",
        outcome: "refused",
        reason: "home_assistant_port_taken",
      },
    ]);
  });

  it("answers Home Assistant's check on the display port, whatever it sends", async () => {
    const core = await testCore({ displayPort: 4140, homeAssistantPort: 8123 });
    const check = (payload: unknown, headers: Record<string, string> = {}) =>
      core.displayServer!.inject({
        method: "POST",
        url: "/auth/login_flow",
        remoteAddress: displayAddress,
        headers: { host: "192.168.1.152:8123", ...headers },
        ...(payload === undefined ? {} : { payload: payload as string }),
      });
    for (const answered of [
      await check(
        JSON.stringify({
          client_id: "http://192.168.1.152:8123/",
          handler: ["homeassistant", null],
          redirect_uri: "http://192.168.1.152:8123/?auth_callback=1",
        }),
        { "content-type": "application/json" },
      ),
      await check(undefined),
      await check("", { "content-type": "application/json" }),
      await check("a=1", {
        "content-type": "application/x-www-form-urlencoded",
      }),
    ]) {
      expect(answered.statusCode).toBe(200);
      expect(answered.json()).toMatchObject({
        type: "form",
        handler: ["homeassistant", null],
        step_id: "init",
      });
    }

    // Only from the home's networks, and never on the core's own port.
    expect(
      (
        await core.displayServer!.inject({
          method: "POST",
          url: "/auth/login_flow",
          remoteAddress: "8.8.8.8",
          headers: { host: "192.168.1.152:8123" },
        })
      ).statusCode,
    ).toBe(403);
    // The core's own port has no such route: without a token, it refuses
    // it as it does any.
    expect(
      core.server.hasRoute({ method: "POST", url: "/auth/login_flow" }),
    ).toBe(false);
  });

  it("doesn't answer it while compatibility is off", async () => {
    const core = await testCore({ displayPort: 4140 });
    const answered = await core.displayServer!.inject({
      method: "POST",
      url: "/auth/login_flow",
      remoteAddress: displayAddress,
      headers: { host: "192.168.1.152:4140" },
      payload: {},
    });
    // No such route: refused, as any is before a token.
    expect(answered.statusCode).toBe(401);
    expect(
      core.displayServer!.hasRoute({ method: "POST", url: "/auth/login_flow" }),
    ).toBe(false);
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
