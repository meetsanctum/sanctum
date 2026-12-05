import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";

import { ManagerRefusal } from "../src/manager.js";
import { openLive, settled } from "./devices-support.js";
import { fakeManager } from "./manager-support.js";
import { claimed, get, testCore, type TestCore } from "./support.js";

const displayAddress = "192.168.3.41";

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
      await check('{"a":1}', { "content-type": "" }),
      await check('{"a":1}', { "content-type": " " }),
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

  it.each([
    ["buffered", "application/json"],
    ["chunked", "application/json"],
    ["buffered", ""],
    ["chunked", ""],
  ])(
    "limits %s login checks with Content-Type %j to 4 KiB",
    async (transport, contentType) => {
      const core = await testCore({
        displayPort: 4140,
        homeAssistantPort: 8123,
      });
      for (const size of [4096, 4097, 100_000]) {
        const body = Buffer.alloc(size, "a");
        const answered = await core.displayServer!.inject({
          method: "POST",
          url: "/auth/login_flow",
          remoteAddress: displayAddress,
          headers: {
            host: "192.168.1.152:8123",
            "content-type": contentType,
          },
          payload:
            transport === "buffered"
              ? body
              : Readable.from([body.subarray(0, 4096), body.subarray(4096)]),
        });
        expect(answered.statusCode).toBe(size <= 4096 ? 200 : 413);
      }
    },
  );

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
