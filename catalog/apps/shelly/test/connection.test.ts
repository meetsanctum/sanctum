import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createConnection,
  type Connection,
  type Snapshot,
} from "../src/connection.js";
import {
  openSession,
  PasswordNeeded,
  Unreachable,
  WrongPassword,
  type Notification,
  type Session,
} from "../src/rpc.js";

vi.mock("../src/rpc.js", async (original) => ({
  ...(await original<typeof import("../src/rpc.js")>()),
  openSession: vi.fn(),
}));

const connections: Connection[] = [];
const timings = {
  answerMs: 100,
  offlineMs: 50,
  firstPauseMs: 10,
  longestPauseMs: 100,
  refreshMs: 1_000,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(openSession).mockReset();
});

afterEach(async () => {
  await Promise.all(
    connections.splice(0).map((connection) => connection.stop()),
  );
  vi.useRealTimers();
});

function device(id = "shellyplus1-abc") {
  const snapshot: Snapshot = {
    info: { id },
    config: { "thermostat:0": { type: "heating" } },
    status: { "switch:0": { output: false } },
  };
  let notify: (notification: Notification) => void = () => {};
  let end: (reason: string | null) => void;
  const closed = new Promise<string | null>((resolve) => {
    end = resolve;
  });
  const session: Session = {
    closed,
    close: vi.fn(() => end(null)),
    call: vi.fn(async (method) => {
      if (method === "Shelly.GetDeviceInfo")
        return structuredClone(snapshot.info);
      if (method === "Shelly.GetConfig")
        return structuredClone(snapshot.config);
      return structuredClone(snapshot.status);
    }),
  };
  return {
    snapshot,
    session,
    /** Ends as a socket the device dropped does, saying why. */
    drop(reason: string) {
      end(reason);
    },
    notify(notification: Notification) {
      notify(notification);
    },
    async open(options: Parameters<typeof openSession>[0]) {
      notify = options.notified;
      return session;
    },
  };
}

function connection(password: () => Promise<string | null> = async () => null) {
  const changed = vi.fn();
  const locked = vi.fn();
  const reachable = vi.fn();
  const log = vi.fn();
  const connection = createConnection({
    key: "shellyplus1-abc",
    address: () => ({ host: "127.0.0.1", port: 80 }),
    password,
    timings,
    events: { changed, locked, reachable },
    log,
  });
  connections.push(connection);
  return { connection, changed, locked, reachable, log };
}

describe("connecting to an owned device", () => {
  it.each([null, undefined, [], 1, "invalid"])(
    "reports its current snapshot when a read-back is %j",
    async (status) => {
      vi.mocked(openSession).mockImplementation(device().open);
      const { connection: kept, changed } = connection();
      kept.update("switch:0", status);
      expect(changed).not.toHaveBeenCalled();
      kept.start();
      await vi.advanceTimersByTimeAsync(0);
      const before = structuredClone(kept.snapshot);
      changed.mockClear();

      kept.update("switch:0", status);

      expect(kept.snapshot).toEqual(before);
      expect(changed).toHaveBeenCalledExactlyOnceWith(before);
    },
  );

  it("says why it lost its connection, but not when it closed it itself", async () => {
    const first = device();
    vi.mocked(openSession)
      .mockImplementationOnce(first.open)
      .mockImplementation(device().open);
    const { connection: kept, log } = connection();
    kept.start();
    await vi.advanceTimersByTimeAsync(0);

    first.drop("It stopped answering");
    await vi.advanceTimersByTimeAsync(timings.firstPauseMs);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "lost its connection (It stopped answering)",
    );
    expect(kept.snapshot).not.toBeNull();

    kept.renew();
    await vi.advanceTimersByTimeAsync(timings.firstPauseMs);
    expect(log).toHaveBeenCalledOnce();
  });

  it.each(["accepts", "refuses"])(
    "retries with a renewed password when an older attempt %s it",
    async (result) => {
      const previous = device();
      if (result === "refuses") {
        vi.mocked(previous.session.call).mockRejectedValue(
          new WrongPassword("old password"),
        );
      }
      let finish!: (session: Session) => void;
      const opening = new Promise<Session>((resolve) => {
        finish = resolve;
      });
      vi.mocked(openSession)
        .mockImplementationOnce(() => opening)
        .mockImplementation(device().open);
      let password = "old one";
      const {
        connection: kept,
        changed,
        locked,
      } = connection(async () => password);
      kept.start();
      await vi.advanceTimersByTimeAsync(0);
      password = "new one";
      kept.renew();
      finish(previous.session);
      await vi.advanceTimersByTimeAsync(0);

      expect(previous.session.close).toHaveBeenCalled();
      expect(
        vi.mocked(openSession).mock.calls.map(([options]) => options.password),
      ).toEqual(["old one", "new one"]);
      expect(changed).toHaveBeenCalledOnce();
      expect(locked).toHaveBeenCalledExactlyOnceWith(false);
      expect(kept.snapshot).not.toBeNull();
    },
  );

  // As the box program does past the connections an app may have at once.
  it("tries again further and further apart while each connection is refused at once", async () => {
    const at: number[] = [];
    vi.mocked(openSession).mockImplementation(async () => {
      at.push(Date.now());
      throw new Unreachable("Refused");
    });
    const { connection: refused, reachable } = connection();
    refused.start();
    await vi.advanceTimersByTimeAsync(500);
    const pauses = at.slice(1).map((ms, index) => ms - at[index]!);
    expect(pauses).toEqual([10, 20, 40, 80, 100, 100, 100]);
    expect(reachable).toHaveBeenLastCalledWith(false);

    const opened = device();
    vi.mocked(openSession).mockImplementation(opened.open);
    await vi.advanceTimersByTimeAsync(100);
    expect(reachable).toHaveBeenLastCalledWith(true);
  });

  it("rejects a different identity before reporting it or sending commands", async () => {
    const other = device("shellyplus1-other");
    vi.mocked(openSession).mockImplementation(other.open);
    const { connection: kept, changed, reachable } = connection();
    kept.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(other.session.close).toHaveBeenCalled();
    expect(kept.snapshot).toBeNull();
    expect(changed).not.toHaveBeenCalled();
    expect(reachable).not.toHaveBeenCalledWith(true);
    await expect(kept.call("Switch.Set", { on: true })).rejects.toThrow(
      "isn't connected",
    );
    expect(other.session.call).not.toHaveBeenCalledWith(
      "Switch.Set",
      expect.anything(),
    );
  });

  it("explicitly clears a persisted password problem on its first successful connection", async () => {
    vi.mocked(openSession).mockImplementation(device().open);
    const { connection: kept, locked } = connection();
    kept.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(locked).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("retains a configuration event received while reconnecting", async () => {
    const first = device();
    const next = device();
    const originalCall = next.session.call;
    let changing = true;
    next.session.call = vi.fn(async (method, params) => {
      if (method === "Shelly.GetStatus" && changing) {
        changing = false;
        next.snapshot.config["thermostat:0"]!.type = "cooling";
        next.notify({
          method: "NotifyEvent",
          params: { events: [{ event: "config_changed" }] },
        });
      }
      return originalCall(method, params);
    });
    vi.mocked(openSession)
      .mockImplementationOnce(first.open)
      .mockImplementation(next.open);
    const { connection: kept } = connection();
    kept.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(kept.snapshot?.config["thermostat:0"]?.type).toBe("heating");

    first.session.close();
    await vi.advanceTimersByTimeAsync(timings.firstPauseMs);
    expect(kept.snapshot?.config["thermostat:0"]?.type).toBe("cooling");
    expect(
      vi
        .mocked(next.session.call)
        .mock.calls.filter(([method]) => method === "Shelly.GetConfig"),
    ).toHaveLength(2);
  });
});

describe.each([PasswordNeeded, WrongPassword])(
  "an established connection rejecting %s",
  (Failure) => {
    it.each(["command", "refresh", "configuration"])(
      "reports its password problem and closes after a failed %s",
      async (operation) => {
        const current = device();
        vi.mocked(openSession).mockImplementation(current.open);
        const { connection: kept, locked } = connection();
        kept.start();
        await vi.advanceTimersByTimeAsync(0);
        vi.mocked(current.session.call).mockRejectedValue(
          new Failure("password refused"),
        );

        if (operation === "command") {
          await expect(kept.call("Switch.Set", { on: true })).rejects.toThrow(
            "password refused",
          );
        } else if (operation === "refresh") {
          await vi.advanceTimersByTimeAsync(timings.refreshMs);
        } else {
          current.notify({
            method: "NotifyEvent",
            params: { events: [{ event: "config_changed" }] },
          });
          await vi.advanceTimersByTimeAsync(0);
        }
        expect(locked).toHaveBeenLastCalledWith(true);
        expect(current.session.close).toHaveBeenCalledOnce();
        expect(kept.snapshot).toBeNull();
      },
    );
  },
);
