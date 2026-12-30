import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";

// A box's WebSocket against a device this test plays byte by byte, also one
// that sends what none should. Shelly's tests run it against a real server.

let written: Buffer = Buffer.alloc(0);
let closed = false;
let lastConnection = 0;
const connected: [string, number][] = [];

(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {
  encodeUtf8: (text) => new TextEncoder().encode(text),
  decodeUtf8: (bytes) => new TextDecoder().decode(bytes),
  parseUrl: (url) => {
    if (!URL.canParse(url)) return null;
    const { href, protocol, username, password, host, hostname, port } =
      new URL(url);
    const { origin, pathname, search, hash } = new URL(url);
    return {
      ...{ href, protocol, username, password, host, hostname, port },
      ...{ origin, pathname, search, hash },
    };
  },
  random: (length) => new Uint8Array(randomBytes(length)),
  sha1: (bytes) => new Uint8Array(createHash("sha1").update(bytes).digest()),
  connect: (address, port) => {
    connected.push([address, port]);
    return (lastConnection += 1);
  },
  write: (_connection, bytes) => {
    written = Buffer.concat([written, bytes]);
  },
  close: () => (closed = true),
};
const { BoxWebSocket } = await import("../src/box-websocket.js");
const { links } = await import("../src/box-links.js");

beforeEach(() => {
  written = Buffer.alloc(0);
  closed = false;
  connected.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const link = () => links.get(lastConnection)!;
const arrive = (...bytes: (string | number[] | Uint8Array)[]) => {
  for (const each of bytes) link()?.data(new Uint8Array(Buffer.from(each)));
};

/** What the app sent since the last look, its frames unmasked. */
function sent() {
  const frames: { opcode: number; payload: string }[] = [];
  while (written.length > 0) {
    expect(written[0]! & 0xf0).toBe(0x80);
    expect(written[1]! & 0x80).toBe(0x80);
    const short = written[1]! & 0x7f;
    const start = short === 126 ? 4 : short === 127 ? 10 : 2;
    const length =
      short === 126
        ? written.readUInt16BE(2)
        : short === 127
          ? Number(written.readBigUInt64BE(2))
          : short;
    const mask = written.subarray(start, start + 4);
    const payload = written.subarray(start + 4, start + 4 + length);
    expect(payload.length).toBe(length);
    frames.push({
      opcode: written[0]! & 0x0f,
      payload: Buffer.from(
        payload.map((byte, at) => byte ^ mask[at & 3]!),
      ).toString("latin1"),
    });
    written = written.subarray(start + 4 + length);
  }
  return frames;
}

/** A frame as a device sends it. */
function frame(opcode: number, payload: string | Buffer, isLast = true) {
  const bytes = Buffer.from(payload);
  const head = Buffer.alloc(
    bytes.length < 126 ? 2 : bytes.length < 65_536 ? 4 : 10,
  );
  head[0] = (isLast ? 0x80 : 0) | opcode;
  head[1] = head.length === 2 ? bytes.length : head.length === 4 ? 126 : 127;
  if (head.length === 4) head.writeUInt16BE(bytes.length, 2);
  if (head.length === 10) head.writeBigUInt64BE(BigInt(bytes.length), 2);
  return Buffer.concat([head, bytes]);
}

function opening(url = "ws://192.0.2.7/rpc") {
  const socket = new BoxWebSocket(url);
  const events: unknown[] = [];
  socket.onopen = () => events.push("open");
  socket.onmessage = ({ data }) => events.push(data);
  socket.onerror = ({ message }) => events.push(`error: ${message}`);
  socket.onclose = ({ code, reason, wasClean }) =>
    events.push({ code, reason, wasClean });
  link().connected();
  const request = written.toString();
  const key = /Sec-WebSocket-Key: (.*)\r\n/.exec(request)![1]!;
  const accept = createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  written = Buffer.alloc(0);
  const answer = [
    "HTTP/1.1 101 Switching Protocols",
    "upgrade: WebSocket",
    "Connection: keep-alive, Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
  ];
  return { socket, events, request, key, answer };
}

const whole = (lines: string[]) => [...lines, "", ""].join("\r\n");

function open() {
  const opened = opening();
  arrive(whole(opened.answer));
  expect(opened.events.splice(0)).toEqual(["open"]);
  return opened;
}

const lost = { code: 1006, reason: "", wasClean: false };

describe("a box's WebSocket as it opens", () => {
  it("asks for the path, with a key of its own each time", () => {
    const first = opening("ws://192.0.2.7:8080/rpc?as=home");
    expect(connected).toEqual([["192.0.2.7", 8080]]);
    expect(first.request).toBe(
      whole([
        "GET /rpc?as=home HTTP/1.1",
        "Host: 192.0.2.7:8080",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${first.key}`,
        "Sec-WebSocket-Version: 13",
      ]),
    );
    expect(Buffer.from(first.key, "base64")).toHaveLength(16);
    const second = opening();
    expect(connected[1]).toEqual(["192.0.2.7", 80]);
    expect(second.key).not.toBe(first.key);
  });

  it("opens on an answer in any pieces, with a message right behind", () => {
    const { socket, events, answer } = opening();
    expect(() => socket.send("early")).toThrow("isn't open yet");
    const bytes = Buffer.concat([
      Buffer.from(whole(answer)),
      frame(1, "hello"),
    ]);
    for (const byte of bytes) arrive([byte]);
    expect(events).toEqual(["open", "hello"]);
    expect(socket.readyState).toBe(BoxWebSocket.OPEN);
  });

  it.each([
    ["another status", 0, "HTTP/1.1 403 Forbidden"],
    ["a status that only starts right", 0, "HTTP/1.1 1010 Odd"],
    ["another key's answer", 3, "Sec-WebSocket-Accept: AAAA"],
    ["no upgrade", 1, "Upgrade: h2c"],
    ["no upgrade of the connection", 2, "Connection: close"],
    ["a protocol nobody asked for", 4, "Sec-WebSocket-Protocol: x"],
    ["an extension nobody asked for", 4, "Sec-WebSocket-Extensions: x"],
    ["a line that is no header", 4, "nonsense"],
  ])("fails on %s", (_what, at, line) => {
    const { socket, events, answer } = opening();
    answer[at] = line;
    arrive(whole(answer));
    expect(events).toEqual([expect.stringMatching(/^error: The device/), lost]);
    expect(closed).toBe(true);
    expect(socket.readyState).toBe(BoxWebSocket.CLOSED);
    expect(written).toHaveLength(0);
  });

  it("fails on an answer that never ends", () => {
    const { events } = opening();
    for (let n = 0; n < 17; n += 1) arrive("x\r\n".repeat(400));
    expect(events).toEqual(["error: The device's answer is too long", lost]);
  });

  it("says why when it can't connect", () => {
    const { events } = opening();
    link().closed("The app may not reach 192.0.2.7:80");
    expect(events).toEqual(["error: The app may not reach 192.0.2.7:80", lost]);
  });

  it("is over soon after it is closed before it opened", async () => {
    const { socket, events } = opening();
    socket.close();
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(["error: It closed before it was open", lost]);
    expect(closed).toBe(true);
  });

  it.each([
    "wss://192.0.2.7/rpc",
    "http://192.0.2.7/rpc",
    "ws://shelly.local/rpc",
    "ws://[::1]/rpc",
    "ws://[::ffff:192.0.2.7]/rpc",
    "ws://me:secret@192.0.2.7/rpc",
    "ws://192.0.2.7/rpc#part",
  ])("refuses %s", (url) => {
    expect(() => new BoxWebSocket(url)).toThrow(SyntaxError);
    expect(connected).toEqual([]);
  });

  it("refuses protocols", () => {
    expect(() => new BoxWebSocket("ws://192.0.2.7", "x")).toThrow("protocols");
  });
});

describe("a box's open WebSocket", () => {
  it.each([0, 1, 125, 126, 65_535, 65_536, 200_000])(
    "carries %i bytes both ways",
    (length) => {
      const { socket, events } = open();
      const text = "x".repeat(length);
      socket.send(text);
      expect(sent()).toEqual([{ opcode: 1, payload: text }]);
      arrive(frame(1, text));
      expect(events).toEqual([text]);
    },
  );

  it("carries text beyond ASCII, a replacement character among it", () => {
    const { events } = open();
    arrive(frame(1, "Küche → 21°C \ufffd"));
    expect(events).toEqual(["Küche → 21°C \ufffd"]);
  });

  it("joins fragments, a character cut in two and a ping among them", () => {
    const { events } = open();
    const text = Buffer.from("a→b");
    arrive(
      Buffer.concat([
        frame(1, text.subarray(0, 2), false),
        frame(9, "still there?"),
        frame(0, "", false),
        frame(0, text.subarray(2, 3), false),
        frame(0, text.subarray(3)),
        frame(1, "next"),
      ]),
    );
    expect(events).toEqual(["a→b", "next"]);
    expect(sent()).toEqual([{ opcode: 10, payload: "still there?" }]);
  });

  it("takes a megabyte in many small parts", () => {
    const { events } = open();
    const bytes = frame(1, "y".repeat(1024 * 1024));
    const { data } = link();
    for (let at = 0; at < bytes.length; at += 16) {
      data(new Uint8Array(bytes.subarray(at, at + 16)));
    }
    expect(events).toHaveLength(1);
    expect(events[0]).toHaveLength(1024 * 1024);
  });

  it.each([
    [
      "a message over the limit, by its head alone",
      1009,
      [0x81, 127, 0, 0, 0, 0, 0, 16, 0, 1],
    ],
    ["a length beyond any", 1009, [0x81, 127, 255, 0, 0, 0, 0, 0, 0, 0]],
    ["a masked frame", 1002, [0x81, 0x81, 1, 2, 3, 4, 5]],
    ["an extension's bit", 1002, [0xc1, 0]],
    ["binary", 1003, [0x82, 0]],
    ["an unknown kind", 1002, [0x83, 0]],
    ["part of no message", 1002, [0x80, 0]],
    ["a message amid another", 1002, [0x01, 1, 65, 0x81, 1, 66]],
    ["a ping in parts", 1002, [0x09, 0]],
    ["a ping that is too long", 1002, [0x89, 126, 0, 126]],
    ["text that isn't UTF-8", 1007, [0x81, 1, 0xff]],
    ["half a code to close with", 1002, [0x88, 1, 3]],
    ["half a code that would otherwise be accepted", 1002, [0x88, 1, 0x0c]],
    ["a code nobody may send", 1002, [0x88, 2, 3, 0xee]],
  ])("ends on %s", (_what, code, bytes) => {
    const { socket, events } = open();
    arrive(bytes);
    expect(events).toEqual([expect.stringMatching(/^error: /), lost]);
    expect(sent()).toEqual([
      { opcode: 8, payload: String.fromCharCode(code >> 8, code & 255) },
    ]);
    expect(closed).toBe(true);
    expect(socket.readyState).toBe(BoxWebSocket.CLOSED);
    socket.send("late");
    socket.close();
    expect(sent()).toEqual([]);
  });

  it("ends on fragments that together are too big", () => {
    const { events } = open();
    const part = "z".repeat(600_000);
    arrive(frame(1, part, false));
    expect(events).toEqual([]);
    arrive(frame(0, part, false));
    expect(events).toEqual(["error: A message is too big", lost]);
  });

  it("answers a device that closes it", () => {
    const { socket, events } = open();
    arrive(frame(8, Buffer.from([3, 0xe9, 98, 121, 101])));
    expect(sent()).toEqual([{ opcode: 8, payload: "\x03\xe9" }]);
    expect(events).toEqual([{ code: 1001, reason: "bye", wasClean: true }]);
    expect(socket.readyState).toBe(BoxWebSocket.CLOSED);
  });

  it("closes once the device agrees, hearing nothing in between", () => {
    const { socket, events } = open();
    socket.close();
    socket.close();
    expect(sent()).toEqual([{ opcode: 8, payload: "" }]);
    socket.send("late");
    arrive(frame(1, "late"), frame(8, ""));
    expect(sent()).toEqual([]);
    expect(events).toEqual([{ code: 1005, reason: "", wasClean: true }]);
    expect(closed).toBe(true);
  });

  it("closes alone where the device never agrees", async () => {
    const { socket, events } = open();
    socket.close();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(events).toEqual([lost]);
    expect(closed).toBe(true);
  });

  it("says when the device is gone", () => {
    const { events } = open();
    link().closed();
    expect(events).toEqual(["error: The device hung up", lost]);
  });

  it("hands over nothing more once a handler closed it", () => {
    const { socket, events } = open();
    socket.onmessage = ({ data }) => {
      events.push(data);
      socket.close();
    };
    arrive(Buffer.concat([frame(1, "one"), frame(1, "two")]));
    expect(events).toEqual(["one"]);
  });

  it("refuses what isn't text, and a reason to close", () => {
    const { socket } = open();
    const bytes = new Uint8Array(1) as unknown as string;
    expect(() => socket.send(bytes)).toThrow("only text");
    expect(() => socket.close(1000)).toThrow("no code");
  });
});
