import { BoxBuffer } from "./box-buffer.js";
import { box } from "./box-host.js";
import { links } from "./box-links.js";
import { currentCall, runAs } from "./box-promises.js";
import { BoxURL } from "./box-web.js";

// The web's WebSocket (RFC 6455) over the box's connections to devices, as far
// as apps use it: `ws://` with an IPv4 address, text messages and the `on…`
// handlers. What a device sends is checked, as anything could have sent it.

/** The most a device's answer to the handshake may take. */
const handshakeLimit = 16 * 1024;
/** The most a message may take, which its fragments share. */
const messageLimit = 1024 * 1024;
/** How long a device has to agree to closing. */
const closeMs = 3_000;
/** What the handshake's key is hashed with. */
const magic = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const opcodes = { rest: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 };

type MessageEvent = { type: "message"; data: string };
type CloseEvent = {
  type: "close";
  code: number;
  reason: string;
  wasClean: boolean;
};
type ErrorEvent = { type: "error"; message: string; error: Error };

/** Why a connection fails, with the code that tells the device. */
class Broken extends Error {
  constructor(
    message: string,
    readonly code = 1002,
  ) {
    super(message);
  }
}

/**
 * Bytes that come in parts of any size. One buffer that doubles, since a
 * device may send a megabyte one byte at a time.
 */
class Gathered {
  #buffer = new Uint8Array(0);
  #length = 0;

  get bytes() {
    return this.#buffer.subarray(0, this.#length);
  }

  add(part: Uint8Array) {
    const length = this.#length + part.length;
    if (length > this.#buffer.length) {
      const grown = new Uint8Array(Math.max(length, 2 * this.#buffer.length));
      grown.set(this.bytes);
      this.#buffer = grown;
    }
    this.#buffer.set(part, this.#length);
    this.#length = length;
  }

  /** Lets go of the first bytes, and of the buffer with the last ones. */
  drop(count: number) {
    const rest = this.#buffer.subarray(count, this.#length);
    this.#length = rest.length;
    if (rest.length === 0) this.#buffer = new Uint8Array(0);
    else this.#buffer.copyWithin(0, count, count + rest.length);
  }
}

/** The text, where the bytes are UTF-8. */
function textOf(bytes: Uint8Array) {
  const text = box.decodeUtf8(bytes);
  // Bytes that aren't became replacement characters, which could also have
  // been sent as such.
  if (text.includes("\ufffd")) {
    const again = box.encodeUtf8(text);
    if (
      again.length !== bytes.length ||
      again.some((byte, at) => byte !== bytes[at])
    ) {
      throw new Broken("A message isn't UTF-8", 1007);
    }
  }
  return text;
}

/** A frame as a client sends it: whole, and masked. */
function frameOf(opcode: number, payload: Uint8Array) {
  const { length } = payload;
  const size = length < 126 ? 0 : length < 65_536 ? 2 : 8;
  const frame = new Uint8Array(2 + size + 4 + length);
  const view = new DataView(frame.buffer);
  frame[0] = 0x80 | opcode;
  frame[1] = 0x80 | (size === 0 ? length : size === 2 ? 126 : 127);
  if (size === 2) view.setUint16(2, length);
  if (size === 8) view.setBigUint64(2, BigInt(length));
  const mask = box.random(4);
  frame.set(mask, 2 + size);
  for (let at = 0; at < length; at += 1) {
    frame[6 + size + at] = payload[at]! ^ mask[at & 3]!;
  }
  return frame;
}

/** The first frame in the bytes, once all of it is there. */
function frameIn(bytes: Uint8Array) {
  if (bytes.length < 2) return;
  const [first, second] = bytes as unknown as [number, number];
  const opcode = first & 0x0f;
  const isLast = (first & 0x80) !== 0;
  // Extensions use these bits, and none was asked for.
  if (first & 0x70) throw new Broken("A frame uses an extension");
  if (second & 0x80) throw new Broken("A device doesn't mask its frames");
  const short = second & 0x7f;
  const size = short < 126 ? 0 : short === 126 ? 2 : 8;
  if (opcode >= 8 && (!isLast || size > 0)) {
    throw new Broken("A control frame is too long or in parts");
  }
  const start = 2 + size;
  if (bytes.length < start) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const length =
    size === 0
      ? short
      : size === 2
        ? view.getUint16(2)
        : Number(view.getBigUint64(2));
  // Known before the payload comes, so none that is too big is gathered.
  if (length > messageLimit) throw new Broken("A message is too big", 1009);
  const end = start + length;
  if (bytes.length < end) return;
  return { opcode, isLast, payload: bytes.subarray(start, end), end };
}

/** Whether the device's answer takes up the handshake; throws if it doesn't. */
function checkHandshake(answer: string, key: string) {
  const [status = "", ...lines] = answer.split("\r\n");
  if (!/^HTTP\/1\.1 101(?: |$)/.test(status)) {
    throw new Broken(`The device answered ${JSON.stringify(status)}`);
  }
  const headers = new Map<string, string>();
  for (const line of lines) {
    const at = line.indexOf(":");
    if (at < 1) throw new Broken("The device's answer isn't HTTP");
    const name = line.slice(0, at).toLowerCase();
    const value = line.slice(at + 1).trim();
    const before = headers.get(name);
    headers.set(name, before === undefined ? value : `${before}, ${value}`);
  }
  const tokens = (name: string) =>
    (headers.get(name) ?? "").toLowerCase().split(/\s*,\s*/);
  const accept = BoxBuffer.from(box.sha1(box.encodeUtf8(key + magic)));
  if (
    !tokens("upgrade").includes("websocket") ||
    !tokens("connection").includes("upgrade") ||
    headers.get("sec-websocket-accept") !== accept.toString("base64") ||
    // Neither was asked for.
    headers.has("sec-websocket-extensions") ||
    headers.has("sec-websocket-protocol")
  ) {
    throw new Broken("The device didn't take up the WebSocket handshake");
  }
}

export class BoxWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  onopen: ((event: { type: "open" }) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly url: string;
  readyState = BoxWebSocket.CONNECTING;

  readonly #connection: number;
  readonly #key = BoxBuffer.from(box.random(16)).toString("base64");
  // Its handlers run as the call that opened it, as Node's do.
  readonly #call = currentCall();
  readonly #arrived = new Gathered();
  #isUpgraded = false;
  /** The message whose fragments are coming. */
  #message: Gathered | undefined;
  #closing: ReturnType<typeof setTimeout> | undefined;

  constructor(url: string, protocols?: unknown) {
    if (protocols !== undefined) {
      throw new Error("A box's WebSocket takes no protocols");
    }
    const at = new BoxURL(url);
    const { href, hostname } = at;
    if (at.protocol !== "ws:" || at.username || at.password || at.hash) {
      throw new SyntaxError(`A box's WebSocket can't open ${href}`);
    }
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      throw new SyntaxError(
        `A box's WebSocket takes an IPv4 address, not ${hostname}`,
      );
    }
    this.url = href;
    this.#connection = box.connect(hostname, at.port ? Number(at.port) : 80);
    links.set(this.#connection, {
      connected: () =>
        box.write(
          this.#connection,
          box.encodeUtf8(
            [
              `GET ${at.pathname}${at.search} HTTP/1.1`,
              `Host: ${at.host}`,
              "Upgrade: websocket",
              "Connection: Upgrade",
              `Sec-WebSocket-Key: ${this.#key}`,
              "Sec-WebSocket-Version: 13",
              "\r\n",
            ].join("\r\n"),
          ),
        ),
      data: (bytes) => runAs(this.#call, () => this.#take(bytes)),
      closed: (error) =>
        runAs(this.#call, () =>
          this.#over(1006, "", new Error(error ?? "The device hung up")),
        ),
    });
  }

  send(text: string) {
    if (typeof text !== "string") {
      throw new TypeError("A box's WebSocket sends only text");
    }
    if (this.readyState === BoxWebSocket.CONNECTING) {
      throw new Error("The WebSocket isn't open yet");
    }
    if (this.readyState !== BoxWebSocket.OPEN) return;
    this.#send(opcodes.text, box.encodeUtf8(text));
  }

  close(...how: unknown[]) {
    if (how.length > 0) {
      throw new Error("A box's WebSocket closes with no code or reason");
    }
    if (this.readyState >= BoxWebSocket.CLOSING) return;
    const wasOpen = this.readyState === BoxWebSocket.OPEN;
    this.readyState = BoxWebSocket.CLOSING;
    const giveUp = () =>
      this.#over(1006, "", new Error("It closed before it was open"));
    if (!wasOpen) {
      // Its handlers never run while the app's code is still at it.
      queueMicrotask(giveUp);
      return;
    }
    this.#send(opcodes.close, new Uint8Array(0));
    this.#closing = setTimeout(() => this.#over(1006, ""), closeMs);
  }

  #send(opcode: number, payload: Uint8Array) {
    box.write(this.#connection, frameOf(opcode, payload));
  }

  /** What the device sent, cut anywhere. */
  #take(bytes: Uint8Array) {
    this.#arrived.add(bytes);
    let read = 0;
    try {
      if (!this.#isUpgraded) {
        read = this.#upgrade();
        if (!this.#isUpgraded) return;
      }
      // A handler may close it, or the device may.
      while (links.has(this.#connection)) {
        const frame = frameIn(this.#arrived.bytes.subarray(read));
        if (!frame) break;
        read += frame.end;
        this.#frame(frame);
      }
    } catch (error) {
      if (!(error instanceof Broken)) throw error;
      if (this.#isUpgraded) {
        const { code } = error;
        this.#send(opcodes.close, new Uint8Array([code >> 8, code & 255]));
      }
      this.#over(1006, "", error);
      return;
    }
    this.#arrived.drop(read);
  }

  /** Answers how long the device's answer to the handshake was. */
  #upgrade() {
    const { bytes } = this.#arrived;
    let end = 0;
    // To the empty line: \r\n\r\n.
    do {
      end = bytes.indexOf(13, end) + 1;
      if (end === 0 || end + 3 > bytes.length) {
        if (bytes.length > handshakeLimit) {
          throw new Broken("The device's answer is too long");
        }
        return 0;
      }
    } while (
      bytes[end] !== 10 ||
      bytes[end + 1] !== 13 ||
      bytes[end + 2] !== 10
    );
    if (end > handshakeLimit) {
      throw new Broken("The device's answer is too long");
    }
    checkHandshake(box.decodeUtf8(bytes.slice(0, end - 1)), this.#key);
    this.#isUpgraded = true;
    if (this.readyState === BoxWebSocket.CONNECTING) {
      this.readyState = BoxWebSocket.OPEN;
      this.onopen?.({ type: "open" });
    }
    return end + 3;
  }

  #frame({ opcode, isLast, payload }: NonNullable<ReturnType<typeof frameIn>>) {
    switch (opcode) {
      case opcodes.ping:
        this.#send(opcodes.pong, payload);
        return;
      case opcodes.pong:
        return;
      case opcodes.close:
        this.#agreeToClose(payload);
        return;
      case opcodes.text:
        if (this.#message) throw new Broken("A message came amid another");
        this.#message = new Gathered();
        break;
      case opcodes.rest:
        if (!this.#message) throw new Broken("Part of no message came");
        break;
      case opcodes.binary:
        throw new Broken("A box's WebSocket takes only text", 1003);
      default:
        throw new Broken(`A frame of an unknown kind came: ${opcode}`);
    }
    const message = this.#message;
    if (message.bytes.length + payload.length > messageLimit) {
      throw new Broken("A message is too big", 1009);
    }
    message.add(payload);
    if (!isLast) return;
    this.#message = undefined;
    const data = textOf(message.bytes);
    if (this.readyState === BoxWebSocket.OPEN) {
      this.onmessage?.({ type: "message", data });
    }
  }

  #agreeToClose(payload: Uint8Array) {
    if (payload.length === 1) {
      throw new Broken("The device closed it with half a code");
    }
    const code = payload.length === 0 ? 1005 : (payload[0]! << 8) | payload[1]!;
    // Those a device may send: 1005, 1006 and 1015 are never sent.
    const isKnown =
      (code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code)) ||
      (code >= 3000 && code <= 4999);
    if (payload.length > 0 && !isKnown) {
      throw new Broken("The device closed it with no valid code");
    }
    const reason = textOf(payload.subarray(2));
    if (this.readyState === BoxWebSocket.OPEN) {
      this.#send(opcodes.close, payload.subarray(0, 2));
    }
    this.#over(code, reason);
  }

  #over(code: number, reason: string, error?: Error) {
    if (!links.delete(this.#connection)) return;
    box.close(this.#connection);
    clearTimeout(this.#closing);
    this.readyState = BoxWebSocket.CLOSED;
    if (error) this.onerror?.({ type: "error", message: error.message, error });
    this.onclose?.({ type: "close", code, reason, wasClean: code !== 1006 });
  }
}
