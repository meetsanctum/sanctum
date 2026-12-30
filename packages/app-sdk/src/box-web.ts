import type { BoxUrl } from "./box-calls.js";
import { box } from "./box-host.js";

// What the SDK, the apps and their libraries use of Node and the web that the
// JavaScript language doesn't have: each only as far as they use it.

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 3) {
    const left = bytes.length - at;
    const group =
      (bytes[at]! << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at + 2] ?? 0);
    for (let digit = 0; digit < 4; digit += 1) {
      text += digit <= left ? alphabet[(group >> (18 - 6 * digit)) & 63]! : "=";
    }
  }
  return text;
}

function fromBase64(text: string) {
  const bytes: number[] = [];
  let group = 0;
  let bits = 0;
  for (const character of text) {
    const value = alphabet.indexOf(character);
    if (value < 0) continue;
    group = ((group << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((group >> bits) & 255);
    }
  }
  return bytes;
}

export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

// Another encoding throws, rather than pass for UTF-8 and answer wrong text.
function isBase64(encoding: unknown) {
  if (encoding === "base64") return true;
  if (encoding === undefined || encoding === "utf8" || encoding === "utf-8") {
    return false;
  }
  throw new Error(`A box's Buffer has no ${String(encoding)} encoding`);
}

/** Node's `Buffer`, for UTF-8 and base64, and written as hex. */
export class BoxBuffer extends Uint8Array {
  // Uint8Array's `from` takes other things, so its types are looser here.
  static override from(
    value: any,
    encodingOrOffset?: any,
    length?: number,
  ): BoxBuffer {
    if (typeof value === "string") {
      const bytes = isBase64(encodingOrOffset)
        ? fromBase64(value)
        : box.encodeUtf8(value);
      return new BoxBuffer(bytes);
    }
    // As Node's: a view of an ArrayBuffer's part, else a copy.
    return value instanceof ArrayBuffer
      ? new BoxBuffer(value, encodingOrOffset, length)
      : new BoxBuffer(value);
  }

  static byteLength(text: string, encoding?: string) {
    return (isBase64(encoding) ? fromBase64(text) : box.encodeUtf8(text))
      .length;
  }

  static concat(list: readonly Uint8Array[]) {
    const size = list.reduce((sum, part) => sum + part.length, 0);
    const whole = new BoxBuffer(size);
    let at = 0;
    for (const part of list) {
      whole.set(part, at);
      at += part.length;
    }
    return whole;
  }

  override toString(encoding?: string): string {
    if (encoding === "hex") return toHex(this);
    return isBase64(encoding) ? toBase64(this) : box.decodeUtf8(this);
  }
}

// application/x-www-form-urlencoded, as URLSearchParams writes a query.
const encodeQuery = (text: string) =>
  encodeURIComponent(text)
    .replace(
      /[!'()~]/g,
      (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(/%20/g, "+");

const decodeQuery = (text: string) => {
  const spaced = text.replace(/\+/g, " ");
  return spaced.replace(/(?:%[\da-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
};

class SearchParams {
  #pairs: [string, string][];
  #changed: () => void;

  constructor(query: string, changed: () => void) {
    this.#changed = changed;
    this.#pairs = query
      .replace(/^\?/, "")
      .split("&")
      .filter(Boolean)
      .map((pair) => {
        const at = pair.indexOf("=");
        return at < 0
          ? [decodeQuery(pair), ""]
          : [decodeQuery(pair.slice(0, at)), decodeQuery(pair.slice(at + 1))];
      });
  }

  get(name: string) {
    return this.#pairs.find(([key]) => key === name)?.[1] ?? null;
  }

  has(name: string) {
    return this.#pairs.some(([key]) => key === name);
  }

  append(name: string, value: string) {
    this.#pairs.push([String(name), String(value)]);
    this.#changed();
  }

  set(name: string, value: string) {
    const at = this.#pairs.findIndex(([key]) => key === name);
    const kept = this.#pairs.filter(
      ([key], index) => key !== name || index === at,
    );
    this.#pairs = kept;
    if (at < 0) kept.push([String(name), String(value)]);
    else kept[at] = [String(name), String(value)];
    this.#changed();
  }

  delete(name: string) {
    this.#pairs = this.#pairs.filter(([key]) => key !== name);
    this.#changed();
  }

  toString() {
    return this.#pairs
      .map(([key, value]) => `${encodeQuery(key)}=${encodeQuery(value)}`)
      .join("&");
  }

  [Symbol.iterator]() {
    return this.#pairs[Symbol.iterator]();
  }
}

/** The web's `URL`, parsed by the box program. Only its query can change. */
export class BoxURL {
  #parts: BoxUrl;
  readonly searchParams: SearchParams;

  constructor(url: string | BoxURL, base?: string | BoxURL) {
    const parts = box.parseUrl(
      String(url),
      base === undefined ? undefined : String(base),
    );
    if (!parts) throw new TypeError("Invalid URL");
    this.#parts = parts;
    this.searchParams = new SearchParams(parts.search, () => {
      const query = this.searchParams.toString();
      const search = query ? `?${query}` : "";
      const stem = this.#parts.href.split(/[?#]/)[0]!;
      this.#parts = {
        ...this.#parts,
        search,
        href: stem + search + this.#parts.hash,
      };
    });
  }

  get href() {
    return this.#parts.href;
  }
  get origin() {
    return this.#parts.origin;
  }
  get protocol() {
    return this.#parts.protocol;
  }
  get username() {
    return this.#parts.username;
  }
  get password() {
    return this.#parts.password;
  }
  get host() {
    return this.#parts.host;
  }
  get hostname() {
    return this.#parts.hostname;
  }
  get port() {
    return this.#parts.port;
  }
  get pathname() {
    return this.#parts.pathname;
  }
  get search() {
    return this.#parts.search;
  }
  get hash() {
    return this.#parts.hash;
  }

  toString() {
    return this.href;
  }
  toJSON() {
    return this.href;
  }
}

class Signal {
  aborted = false;
  reason: unknown;
  onabort: (() => void) | null = null;
  readonly listeners = new Set<() => void>();

  addEventListener(_type: "abort", listener: () => void) {
    this.listeners.add(listener);
  }
  removeEventListener(_type: "abort", listener: () => void) {
    this.listeners.delete(listener);
  }
  throwIfAborted() {
    if (this.aborted) throw this.reason;
  }
}

export class BoxAbortController {
  readonly signal = new Signal();

  abort(reason?: unknown) {
    const { signal } = this;
    if (signal.aborted) return;
    signal.aborted = true;
    if (reason === undefined) {
      reason = new Error("This operation was aborted");
      (reason as Error).name = "AbortError";
    }
    signal.reason = reason;
    signal.onabort?.();
    for (const listener of [...signal.listeners]) listener();
    signal.listeners.clear();
  }
}

const words = (value: unknown) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

const logged = (...values: unknown[]) => box.log(values.map(words).join(" "));

export const boxConsole = {
  log: logged,
  info: logged,
  warn: logged,
  error: logged,
  debug: logged,
};
