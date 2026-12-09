import { describe, expect, it, vi } from "vitest";

import {
  createFoundList,
  takeOwnDevices,
  type OwnDevice,
} from "../src/driver-kit.js";
import type { DeviceInfo } from "../src/devices.js";
import type { FoundReport } from "../src/found-devices.js";
import { maxFound } from "../src/found-devices.js";

// What drivers that add the devices they find share: taking on their own
// devices as they start, a removal meanwhile included, and sending the core
// what they found, one list at a time.

const appId = "sanctum.example";

const device = (key: string | null, driver = appId) =>
  ({ id: `device:${key}`, driver, key }) as unknown as DeviceInfo;

function startingCore(devices: DeviceInfo[]) {
  let removed: ((event: { device: DeviceInfo }) => Promise<void>) | undefined;
  let answer!: () => void;
  const answered = new Promise<void>((done) => {
    answer = done;
  });
  const presented: string[][] = [];
  const ctx = {
    appId,
    events: {
      on: vi.fn(async (_name: string, handler: typeof removed) => {
        removed = handler;
      }),
    },
    devices: {
      // As the core does, the list as it stood when asked.
      list: vi.fn(async () => {
        const listed = [...devices];
        await answered;
        return listed;
      }),
      present: vi.fn(async ({ keys }: { keys: string[] }) => {
        presented.push(keys);
      }),
    },
  };
  return {
    ctx: ctx as unknown as Parameters<typeof takeOwnDevices>[0],
    presented,
    answer,
    remove: (each: DeviceInfo) => removed!({ device: each }),
    followed: () => ctx.events.on.mock.calls.map(([name]) => name),
  };
}

describe("taking on the driver's own devices", () => {
  it("presents and takes on each of its own, and none of another's", async () => {
    const core = startingCore([
      device("a"),
      device("b"),
      device("c", "sanctum.other"),
      device(null),
      device(""),
    ]);
    const taken: string[] = [];
    const starting = takeOwnDevices(core.ctx, {
      take: (each) => {
        taken.push(each.key);
      },
      removed: () => {},
    });
    core.answer();
    await starting;

    expect(core.followed()).toEqual(["device.removed"]);
    expect(core.presented).toEqual([["a", "b"]]);
    expect(taken).toEqual(["a", "b"]);
  });

  it("leaves out one removed while the list was being read", async () => {
    const core = startingCore([device("a"), device("b")]);
    const taken: string[] = [];
    const removed: string[] = [];
    const starting = takeOwnDevices(core.ctx, {
      take: (each) => {
        taken.push(each.key);
      },
      removed: (each) => {
        removed.push(each.key);
      },
    });
    await vi.waitFor(() => expect(core.ctx.devices.list).toHaveBeenCalled());
    await core.remove(device("a"));
    core.answer();
    await starting;

    expect(removed).toEqual(["a"]);
    expect(core.presented).toEqual([["b"]]);
    expect(taken).toEqual(["b"]);
  });

  it("leaves out one removed while an earlier one was being taken on", async () => {
    const core = startingCore([device("a"), device("b")]);
    core.answer();
    const taken: string[] = [];
    await takeOwnDevices(core.ctx, {
      take: async (each) => {
        taken.push(each.key);
        if (each.key === "a") await core.remove(device("b"));
      },
      removed: () => {},
    });

    expect(taken).toEqual(["a"]);
  });

  it("releases one removed while it was being taken on", async () => {
    const core = startingCore([device("a")]);
    core.answer();
    let began!: () => void;
    const taking = new Promise<void>((done) => {
      began = done;
    });
    let release!: () => void;
    const answer = new Promise<void>((done) => {
      release = done;
    });
    const taken = new Set<string>();
    const removed: string[] = [];
    const starting = takeOwnDevices(core.ctx, {
      take: async (each) => {
        began();
        await answer;
        taken.add(each.key);
      },
      removed: (each) => {
        removed.push(each.key);
        taken.delete(each.key);
      },
    });
    await taking;
    try {
      await core.remove(device("a"));
      expect(removed).toEqual(["a"]);
    } finally {
      release();
      await starting;
    }

    expect(removed).toEqual(["a", "a"]);
    expect([...taken]).toEqual([]);
  });

  it("hands on removals once started, of its own devices only", async () => {
    const core = startingCore([]);
    core.answer();
    const removed: OwnDevice[] = [];
    await takeOwnDevices(core.ctx, {
      take: () => {},
      removed: (each) => {
        removed.push(each);
      },
    });
    await core.remove(device("a"));
    await core.remove(device("b", "sanctum.other"));
    await core.remove(device(null));
    await core.remove(device(""));

    expect(removed.map((each) => each.key)).toEqual(["a"]);
  });
});

describe("the list of devices found", () => {
  const row = (key: string): FoundReport => ({ key, name: key });

  function listingCore() {
    const sent: FoundReport[][] = [];
    const logs: string[] = [];
    const found = vi.fn(async (list: FoundReport[]) => {
      sent.push(list);
    });
    const ctx = { devices: { found }, log: (line: string) => logs.push(line) };
    return {
      ctx: ctx as unknown as Parameters<typeof createFoundList>[0],
      sent,
      logs,
      found,
    };
  }

  it("sends what is found as each list is sent, one list at a time", async () => {
    const core = listingCore();
    let release!: () => void;
    core.found.mockImplementationOnce(async (list) => {
      core.sent.push(list);
      await new Promise<void>((done) => {
        release = done;
      });
    });
    let rows = [row("a")];
    const found = createFoundList(core.ctx, () => rows);

    const first = found.list();
    rows = [row("a"), row("b")];
    const second = found.list();
    await vi.waitFor(() => expect(core.sent).toHaveLength(1));
    // The second waits for the first's answer.
    await new Promise((done) => setTimeout(done, 10));
    expect(core.sent).toHaveLength(1);
    release();
    await Promise.all([first, second]);

    expect(core.sent).toEqual([
      [row("a"), row("b")],
      [row("a"), row("b")],
    ]);
  });

  it(`sends at most ${maxFound}`, async () => {
    const core = listingCore();
    const rows = Array.from({ length: maxFound + 5 }, (_, i) => row(`d${i}`));
    await createFoundList(core.ctx, () => rows).list();

    expect(core.sent[0]).toHaveLength(maxFound);
  });

  it("logs a list that fails and sends the next", async () => {
    const core = listingCore();
    core.found.mockRejectedValueOnce(new Error("busy"));
    const found = createFoundList(core.ctx, () => [row("a")]);

    await found.list();
    await found.list();

    expect(core.logs).toEqual([
      "could not list the devices found (Error: busy)",
    ]);
    expect(core.sent).toEqual([[row("a")]]);
  });

  it("waits for the active list and skips queued lists when stopped", async () => {
    const core = listingCore();
    let started!: () => void;
    const active = new Promise<void>((done) => {
      started = done;
    });
    let release!: () => void;
    const answer = new Promise<void>((done) => {
      release = done;
    });
    core.found.mockImplementationOnce(async (list) => {
      core.sent.push(list);
      started();
      await answer;
    });
    const found = createFoundList(core.ctx, () => [row("a")]);
    const first = found.list();
    await active;
    const queued = found.list();
    let stopped = false;
    const stopping = found.stop().then(() => {
      stopped = true;
    });

    try {
      await new Promise((done) => setImmediate(done));
      expect(stopped).toBe(false);
      expect(core.found).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await Promise.all([first, queued, stopping]);
    }

    expect(stopped).toBe(true);
    expect(core.found).toHaveBeenCalledTimes(1);
    expect(core.sent).toEqual([[row("a")]]);
  });

  it("sends nothing once stopped", async () => {
    const core = listingCore();
    const found = createFoundList(core.ctx, () => [row("a")]);
    await found.stop();
    await found.list();

    expect(core.found).not.toHaveBeenCalled();
  });
});
