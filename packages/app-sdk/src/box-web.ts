import type { BoxUrl } from "./box-calls.js";
import { box } from "./box-host.js";

// What the SDK, the apps and their libraries use of Node and the web that the
// JavaScript language doesn't have: each only as far as they use it.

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

/** The web's `DOMException`: an error known by its name. */
export class BoxDOMException extends Error {
  override readonly name: string;

  constructor(message = "", name = "Error") {
    super(message);
    this.name = name;
  }
}

let aborts = 0;
let abortSignal: (signal: BoxAbortSignal, reason?: unknown) => void;

/**
 * The web's `AbortSignal`. One made of others hears from them only while
 * someone listens to it, and asks them otherwise, so one that is forgotten
 * leaves nothing with a signal that lives on.
 */
export class BoxAbortSignal {
  readonly #listeners = new Set<() => void>();
  #onabort: (() => void) | null = null;
  #sources: readonly BoxAbortSignal[] = [];
  #abort: { reason: unknown; order: number } | undefined;
  readonly #hear = () => this.#tell();

  static abort(reason?: unknown) {
    const signal = new BoxAbortSignal();
    abortSignal(signal, reason);
    return signal;
  }

  static timeout(ms: number) {
    const signal = new BoxAbortSignal();
    setTimeout(() => {
      const message = "The operation was aborted due to timeout";
      abortSignal(signal, new BoxDOMException(message, "TimeoutError"));
    }, ms);
    return signal;
  }

  static any(sources: Iterable<BoxAbortSignal>) {
    const signal = new BoxAbortSignal();
    signal.#sources = [...sources];
    return signal;
  }

  static {
    // Only its controller aborts one.
    abortSignal = (signal, reason) => {
      if (signal.#aborted()) return;
      if (reason === undefined) {
        const message = "This operation was aborted";
        reason = new BoxDOMException(message, "AbortError");
      }
      signal.#abort = { reason, order: (aborts += 1) };
      signal.#tell();
    };
  }

  /** The first of what aborted it. */
  #aborted(): { reason: unknown; order: number } | undefined {
    if (this.#abort || this.#sources.length === 0) return this.#abort;
    const [first] = this.#sources
      .flatMap((source) => source.#aborted() ?? [])
      .sort((a, b) => a.order - b.order);
    return (this.#abort = first);
  }

  #tell() {
    this.#aborted();
    const told = [...this.#listeners];
    this.#listeners.clear();
    this.#leaveSources();
    for (const listener of told) {
      try {
        listener();
      } catch (error) {
        // As on the web: the others hear it, and it is nobody's to catch.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  #leaveSources() {
    for (const source of this.#sources) {
      source.removeEventListener("abort", this.#hear);
    }
  }

  set onabort(listener: (() => void) | null) {
    if (this.#onabort) this.removeEventListener("abort", this.#onabort);
    this.#onabort = listener;
    if (listener) this.addEventListener("abort", listener);
  }

  get aborted() {
    return this.#aborted() !== undefined;
  }

  get reason() {
    return this.#aborted()?.reason;
  }

  throwIfAborted() {
    if (this.aborted) throw this.reason;
  }

  /** Each listener is told once, as there is one abort at most. */
  addEventListener(_type: "abort", listener: () => void) {
    if (this.aborted) return;
    if (this.#listeners.size === 0) {
      for (const source of this.#sources) {
        source.addEventListener("abort", this.#hear);
      }
    }
    this.#listeners.add(listener);
  }

  removeEventListener(_type: "abort", listener: () => void) {
    if (this.#listeners.delete(listener) && this.#listeners.size === 0) {
      this.#leaveSources();
    }
  }
}

export class BoxAbortController {
  readonly signal = new BoxAbortSignal();

  abort(reason?: unknown) {
    abortSignal(this.signal, reason);
  }
}

/** What Node's own waits fail with where a signal ends them. */
export const abortError = ({ reason }: BoxAbortSignal) =>
  Object.assign(new Error("The operation was aborted", { cause: reason }), {
    name: "AbortError",
    code: "ABORT_ERR",
  });

export class BoxTextEncoder {
  encode(text = "") {
    return box.encodeUtf8(text);
  }
}

/** The text, or null where the bytes aren't UTF-8. */
export function utf8Of(bytes: Uint8Array) {
  const text = box.decodeUtf8(bytes);
  // Bytes that aren't became replacement characters, which could also have
  // been sent as such.
  if (text.includes("\ufffd")) {
    const again = box.encodeUtf8(text);
    if (
      again.length !== bytes.length ||
      again.some((byte, at) => byte !== bytes[at])
    ) {
      return null;
    }
  }
  return text;
}

/** The web's `TextDecoder`, for whole texts in UTF-8. */
export class BoxTextDecoder {
  readonly #isFatal: boolean;
  readonly #keepsMark: boolean;

  constructor(
    label = "utf-8",
    {
      fatal = false,
      ignoreBOM = false,
    }: { fatal?: boolean; ignoreBOM?: boolean } = {},
  ) {
    if (!/^utf-?8$/i.test(label)) {
      throw new RangeError(`A box's TextDecoder is for UTF-8, not "${label}"`);
    }
    this.#isFatal = fatal;
    this.#keepsMark = ignoreBOM;
  }

  decode(bytes = new Uint8Array(0), options: { stream?: boolean } = {}) {
    if (!(bytes instanceof Uint8Array) || options.stream) {
      throw new TypeError("A box's TextDecoder takes whole texts' bytes");
    }
    const text = this.#isFatal ? utf8Of(bytes) : box.decodeUtf8(bytes);
    if (text === null) throw new TypeError("The bytes aren't UTF-8");
    return !this.#keepsMark && text.startsWith("\ufeff") ? text.slice(1) : text;
  }
}

const startedAt = Date.now();
let elapsed = 0;

/**
 * The web's `performance`, for how long something took. A box has only the
 * home's clock: set back, the time stands still, and set ahead, it jumps.
 */
export const performance = {
  now: () => (elapsed = Math.max(elapsed, Date.now() - startedAt)),
};

/** The web's `structuredClone`, for plain objects, lists and simple values. */
export function structuredClone<T>(value: T): T {
  if (typeof value === "function" || typeof value === "symbol") {
    throw new Error("A box's structuredClone copies data only");
  }
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(structuredClone) as T;
  const prototype = Object.getPrototypeOf(value) as unknown;
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("A box's structuredClone copies plain objects and lists");
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, part]) => [key, structuredClone(part)]),
  ) as T;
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
