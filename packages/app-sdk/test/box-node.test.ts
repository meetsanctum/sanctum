import nodesEvents from "node:events";
import nodesNet from "node:net";
import nodesTimers from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";
import { links } from "../src/box-links.js";

// What a box's bundle gets for Node's events, connections and waits, beside
// Node's own: each runs the same steps.

const calls: unknown[][] = [];
let connections = 0;
(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {
  connect(address, port) {
    calls.push(["connect", address, port]);
    return (connections += 1);
  },
  write: (connection, bytes) =>
    void calls.push(["write", connection, [...bytes]]),
  close: (connection) => void calls.push(["close", connection]),
  parseUrl: (url) => (URL.canParse(url) ? ({} as never) : null),
};
const util = await import("../src/box-node-util.js");
const { default: assert } = await import("../src/box-node-assert.js");
const { Stream } = await import("../src/box-node-stream.js");
const oursEvents = await import("../src/box-node-events.js");
const oursNet = await import("../src/box-node-net.js");
const oursTimers = await import("../src/box-node-timers-promises.js");
const web = await import("../src/box-web.js");
const { runAs, currentCall } = await import("../src/box-promises.js");

const soon = () => new Promise((done) => setTimeout(done, 5));

describe.each([
  ["Node's", nodesEvents as unknown as typeof oursEvents],
  ["a box's", oursEvents],
])("%s events", (_, { EventEmitter, once }) => {
  it("go to who listened as they came, in order", () => {
    const heard: string[] = [];
    const emitter = new EventEmitter();
    const late = () => heard.push("late");
    const gone = () => heard.push("gone");
    emitter
      .on("a", function (this: unknown, ...args) {
        heard.push(`first ${args.join()} ${this === emitter}`);
        emitter.off("a", gone).on("a", late);
      })
      .once("a", () => heard.push("once"))
      .on("a", gone);
    expect(emitter.listenerCount("a")).toBe(3);
    expect(emitter.emit("a", 1, 2)).toBe(true);
    expect(emitter.listenerCount("a")).toBe(2);
    emitter.off("a", late).emit("a");
    expect(heard).toEqual(["first 1,2 true", "once", "gone", "first  true"]);
    expect(emitter.removeAllListeners().emit("a")).toBe(false);
  });

  it("calls a once listener only once across nested emissions", () => {
    const emitter = new EventEmitter();
    const heard: string[] = [];
    emitter.on("a", (nested: boolean) => {
      heard.push(nested ? "nested" : "outer");
      if (!nested) emitter.emit("a", true);
    });
    emitter.once("a", () => {
      heard.push("once");
      emitter.emit("a", true);
    });

    emitter.emit("a", false);

    expect(heard).toEqual(["outer", "nested", "once", "nested"]);
    expect(emitter.listenerCount("a")).toBe(1);
  });

  it("takes away one listener at a time, a waiting one too", () => {
    const emitter = new EventEmitter();
    const twice = () => {};
    emitter.on("a", twice).once("a", twice).on("a", twice);
    emitter.removeListener("a", twice).removeListener("a", twice);
    expect(emitter.listenerCount("a")).toBe(1);
    emitter.on("b", twice).removeAllListeners("b");
    expect(emitter.listenerCount("b")).toBe(0);
    expect(emitter.listenerCount("a")).toBe(1);
  });

  it("throws an error nobody hears", () => {
    const emitter = new EventEmitter();
    const error = new Error("unheard");
    expect(() => emitter.emit("error", error)).toThrow(error);
    emitter.on("error", () => {});
    expect(emitter.emit("error", error)).toBe(true);
  });

  it("can be waited for, until an error comes first", async () => {
    const emitter = new EventEmitter();
    const next = once(emitter, "a");
    emitter.emit("a", 1, 2);
    expect(await next).toEqual([1, 2]);
    const failed = once(emitter, "a");
    emitter.emit("error", new Error("came first"));
    await expect(failed).rejects.toThrow("came first");
    const error = once(emitter, "error");
    emitter.emit("error", 1);
    expect(await error).toEqual([1]);
    expect(emitter.listenerCount("a") + emitter.listenerCount("error")).toBe(0);
  });
});

describe.each([
  ["Node", { AbortController, AbortSignal, DOMException }],
  [
    "a box",
    {
      AbortController: web.BoxAbortController,
      AbortSignal: web.BoxAbortSignal,
      DOMException: web.BoxDOMException,
    } as unknown as {
      AbortController: typeof AbortController;
      AbortSignal: typeof AbortSignal;
      DOMException: typeof DOMException;
    },
  ],
])("an abort in %s", (where, globals) => {
  const { AbortController, AbortSignal, DOMException } = globals;
  const timers = where === "Node" ? nodesTimers : oursTimers;
  const events = where === "Node" ? nodesEvents : oursEvents;

  it("comes once, with its reason", () => {
    const abort = new AbortController();
    const { signal } = abort;
    let heard = 0;
    const stays = () => (heard += 1);
    const goes = () => (heard += 10);
    signal.addEventListener("abort", stays, { once: true });
    signal.addEventListener("abort", stays);
    signal.addEventListener("abort", goes);
    signal.removeEventListener("abort", goes);
    signal.throwIfAborted();
    expect([signal.aborted, signal.reason]).toEqual([false, undefined]);
    abort.abort();
    abort.abort(new Error("later"));
    signal.addEventListener("abort", stays);
    expect([signal.aborted, heard]).toEqual([true, 1]);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect(signal.reason).toMatchObject({
      name: "AbortError",
      message: "This operation was aborted",
    });
    expect(() => signal.throwIfAborted()).toThrow(signal.reason as Error);
    const error = new Error("ours");
    expect(AbortSignal.abort(error).reason).toBe(error);
  });

  it("goes on to the signals made of it, the first one's reason with it", () => {
    const [first, second] = [new AbortController(), new AbortController()];
    const inner = AbortSignal.any([second.signal]);
    const either = AbortSignal.any([first.signal, inner]);
    const asked = AbortSignal.any([first.signal, second.signal]);
    let heard = 0;
    either.onabort = () => (heard += 10);
    either.onabort = () => (heard += 1);
    expect(either.aborted).toBe(false);
    second.abort("second");
    first.abort("first");
    expect([either.reason, asked.reason, heard]).toEqual([
      "second",
      "second",
      1,
    ]);
    expect(AbortSignal.any([either]).reason).toBe("second");
    expect(AbortSignal.any([]).aborted).toBe(false);
  });

  it("comes after a time", async () => {
    const signal = AbortSignal.timeout(1);
    await new Promise((done) => signal.addEventListener("abort", done));
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect(signal.reason).toMatchObject({ name: "TimeoutError" });
  });

  it("ends a wait, for a time or an event", async () => {
    expect(await timers.setTimeout(1, "over")).toBe("over");
    const abort = new AbortController();
    const signal = abort.signal as never;
    const emitter = new events.EventEmitter();
    const waits = [
      timers.setTimeout(10_000, null, { signal }),
      events.once(emitter as never, "a", { signal }),
    ];
    const reason = new Error("stop");
    abort.abort(reason);
    waits.push(timers.setTimeout(1, null, { signal }));
    waits.push(events.once(emitter as never, "a", { signal }));
    for (const wait of waits) {
      await expect(wait).rejects.toMatchObject({
        name: "AbortError",
        code: "ABORT_ERR",
        cause: reason,
      });
    }
    expect(emitter.listenerCount("a")).toBe(0);
  });
});

it("a box's signal leaves nothing with the signals it is made of", () => {
  const source = new web.BoxAbortSignal();
  let held = 0;
  const { addEventListener, removeEventListener } = source;
  source.addEventListener = (...args) => {
    held += 1;
    addEventListener.apply(source, args);
  };
  source.removeEventListener = (...args) => {
    held -= 1;
    removeEventListener.apply(source, args);
  };
  const made = web.BoxAbortSignal.any([source]);
  const listener = () => {};
  expect([held, made.aborted]).toEqual([0, false]);
  made.addEventListener("abort", listener);
  expect(held).toBe(1);
  made.removeEventListener("abort", listener);
  expect(held).toBe(0);
});

it("a box's structuredClone copies data, and refuses the rest", () => {
  const data = { a: [1, { b: null }], c: undefined, d: "e" };
  const copy = web.structuredClone(data);
  expect(copy).toEqual(structuredClone(data));
  expect(copy.a[1]).not.toBe(data.a[1]);
  for (const other of [new Map(), new Date(), () => 1, [new Uint8Array(1)]]) {
    expect(() => web.structuredClone(other)).toThrow("structuredClone copies");
  }
});

describe("a box's Socket", () => {
  const to = { host: "192.0.2.1", port: 6053 };
  /** What a socket says, and the link the box's events go to. */
  function opened() {
    calls.length = 0;
    const said: unknown[] = [];
    const socket = runAs("opener", () => oursNet.createConnection(to));
    for (const name of ["connect", "data", "end", "error", "close"]) {
      socket.on(name, (value: unknown) => {
        said.push([name, value instanceof Error ? value.message : value]);
        expect(currentCall()).toBe("opener");
      });
    }
    const link = links.get(connections)!;
    return { socket, said, link, id: connections };
  }

  it("connects, sends what was written before, and ends with the device", async () => {
    const { socket, said, link, id } = opened();
    const written: unknown[] = [];
    socket.write(new Uint8Array([1]), (error) => written.push(error));
    expect(calls).toEqual([["connect", to.host, to.port]]);
    link.connected();
    socket.write(new Uint8Array([2, 3]));
    link.data(new Uint8Array([4]));
    await soon();
    expect(written).toEqual([undefined]);
    link.closed();
    expect(socket.destroyed).toBe(true);
    await soon();
    expect(calls.slice(1, 3)).toEqual([
      ["write", id, [1]],
      ["write", id, [2, 3]],
    ]);
    expect(said).toEqual(
      [
        ["connect", undefined],
        ["data", Buffer.from([4])],
        ["end", undefined],
        ["close", false],
      ].map(([name, value]) => [
        name,
        value instanceof Buffer
          ? expect.objectContaining({ 0: 4, length: 1 })
          : value,
      ]),
    );
    expect(links.has(id)).toBe(false);
  });

  it.each([
    ["ECONNREFUSED: Connection refused (os error 61)", "ECONNREFUSED"],
    ["ETIMEDOUT: The device didn't connect within 30 seconds", "ETIMEDOUT"],
    ["The app may not reach 192.0.2.1:6053", undefined],
  ])("fails with Node's code for %j", async (text, code) => {
    const { socket, said, link } = opened();
    let failure: { code?: string } | undefined;
    socket.once("error", (error) => (failure = error));
    const refused: unknown[] = [];
    socket.write(new Uint8Array(1), (error) => refused.push(error));
    link.closed(text);
    await soon();
    expect(failure?.code).toBe(code);
    expect(said).toEqual([
      ["error", text],
      ["close", true],
    ]);
    expect(refused).toMatchObject([{ code: "ERR_STREAM_DESTROYED" }]);
  });

  it("says nothing more once it was let go of", async () => {
    const { socket, said, link, id } = opened();
    link.connected();
    expect(socket.destroy().destroy().destroyed).toBe(true);
    expect(calls.at(-1)).toEqual(["close", id]);
    const refused: unknown[] = [];
    expect(
      socket.write(new Uint8Array(1), (error) => refused.push(error)),
    ).toBe(false);
    await soon();
    expect(said).toEqual([
      ["connect", undefined],
      ["close", false],
    ]);
    expect(refused).toMatchObject([{ code: "ERR_STREAM_DESTROYED" }]);
    expect(calls.filter(([what]) => what === "write")).toEqual([]);
  });

  it("says where the connection goes from and to", () => {
    const { socket, link } = opened();
    const heard: unknown[] = [];
    socket.once("connect", () => heard.push(socket.localAddress));
    link.connected("192.0.2.9");
    expect([...heard, socket.remoteAddress]).toEqual(["192.0.2.9", to.host]);
  });

  it("holds back what arrives while it's paused, the end too", async () => {
    const { socket, said, link } = opened();
    link.connected();
    said.length = 0;
    let isFirst = true;
    socket.on("data", () => {
      if (isFirst) socket.pause();
      isFirst = false;
    });
    for (const byte of [1, 2, 3]) link.data(new Uint8Array([byte]));
    link.closed();
    await soon();
    expect(said).toMatchObject([["data", { 0: 1 }]]);
    socket.resume();
    await soon();
    expect(said.slice(1)).toMatchObject([
      ["data", { 0: 2 }],
      ["data", { 0: 3 }],
      ["end", undefined],
      ["close", false],
    ]);
  });

  it("says nothing it held back once it was let go of", async () => {
    const { socket, said, link } = opened();
    link.connected();
    socket.pause();
    link.data(new Uint8Array([1]));
    socket.resume().destroy();
    await soon();
    expect(said.map((each) => (each as unknown[])[0])).toEqual([
      "connect",
      "close",
    ]);
  });

  it("says when nothing went either way for a time", async () => {
    vi.useFakeTimers();
    try {
      const { socket, link } = opened();
      let timeouts = 0;
      socket.setTimeout(100, () => (timeouts += 1));
      vi.advanceTimersByTime(90);
      link.connected();
      vi.advanceTimersByTime(90);
      link.data(new Uint8Array(1));
      vi.advanceTimersByTime(90);
      socket.write(new Uint8Array(1));
      vi.advanceTimersByTime(99);
      expect(timeouts).toBe(0);
      vi.advanceTimersByTime(1);
      expect([timeouts, socket.destroyed]).toEqual([1, false]);
      socket.setTimeout(100, () => (timeouts += 1)).setTimeout(0);
      vi.advanceTimersByTime(1_000);
      socket.setTimeout(100).destroy();
      vi.advanceTimersByTime(1_000);
      expect(timeouts).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses what it doesn't do", () => {
    const { socket } = opened();
    expect(() => socket.write("text" as never)).toThrow("only bytes");
    expect(() => socket.connect(to)).toThrow("connects once");
  });

  it.each([
    "::1",
    "fe80::1",
    "::ffff:1.2.3.4",
    "1.2.3.4",
    "lamp.local",
    "",
    ":",
    "1::2::3",
    "[::1]",
    "::1/a",
  ])("knows whether %j is an IPv6 address", (text) => {
    expect(oursNet.isIPv6(text)).toBe(nodesNet.isIPv6(text));
  });
});

describe("a box's small modules", () => {
  it("make a promise of what takes a callback", async () => {
    const half = util.promisify(
      (of: number, done: (error: unknown, half?: number) => void) =>
        of % 2 === 0 ? done(null, of / 2) : done(new Error("odd")),
    );
    expect(await half(4)).toBe(2);
    await expect(half(3)).rejects.toThrow("odd");
  });

  it("make a class of a stream as it was done before classes", () => {
    function Own(this: object) {
      (Stream as unknown as () => void).call(this);
    }
    util.inherits(Own, Stream);
    const own = new (
      Own as unknown as new () => { emit(name: string): void }
    )();
    expect(own).toBeInstanceOf(Stream);
    expect(() => own.emit("close")).toThrow("Stream has no emit");
  });

  it("check what has to hold", () => {
    assert(1, "holds");
    assert.strictEqual("a", "a");
    expect(() => assert(0, "fails")).toThrow("fails");
    expect(() => assert.strictEqual(1, 2)).toThrow("1 is not 2");
  });

  it("go on after what is already waiting", async () => {
    const order: string[] = [];
    const later = oursTimers.setImmediate().then(() => order.push("later"));
    await Promise.resolve().then(() => order.push("first"));
    await later;
    expect(order).toEqual(["first", "later"]);
  });
});
