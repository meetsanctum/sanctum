import { describe, it, expect, vi } from "vitest";
import { ManagerRefusal } from "../src/manager.js";
import { fakeManager } from "./manager-support.js";
import { claimed, get, post, sharedClient, testCore } from "./support.js";

const url = "/api/system/zigbee-adapter";
const revision = "a".repeat(64);
const choice = {
  revision,
  path: "/dev/ttyUSB0",
  adapter: "zstack",
  replace: false,
};
const info = { revision, active: false, chosen: null, candidates: [] };

describe("Zigbee adapter settings", () => {
  it("checks the client and selection before asking the manager", async () => {
    const zigbeeAdapter = vi.fn().mockResolvedValue(info);
    const manager = { ...fakeManager().manager, zigbeeAdapter };
    const core = await testCore({ manager });
    const person = await claimed(core);
    const shared = sharedClient(core);
    expect((await post(core, url, choice)).statusCode).toBe(401);
    for (const body of [
      { ...choice, adapter: "other" },
      { ...choice, baudRate: 0 },
      { ...choice, replace: undefined },
      { ...choice, extra: 1 },
    ]) {
      expect((await post(core, url, body, person)).statusCode).toBe(400);
    }
    expect(zigbeeAdapter).not.toHaveBeenCalled();
    expect((await get(core, url, shared)).json()).toEqual(info);
    expect((await post(core, url, choice, shared)).statusCode).toBe(200);
    expect(zigbeeAdapter).toHaveBeenLastCalledWith(choice);
    zigbeeAdapter.mockRejectedValueOnce(new ManagerRefusal("changed", 409));
    expect((await post(core, url, choice, person)).statusCode).toBe(409);
  });
});
