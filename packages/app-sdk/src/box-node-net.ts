import { bufferOf } from "./box-buffer.js";
import { box } from "./box-host.js";
import { links } from "./box-links.js";
import { EventEmitter } from "./box-node-events.js";
import { currentCall, queueMicrotask, runAs } from "./box-promises.js";

// What a box's bundle gets for "node:net": connections to devices, over the
// box's own.

type Written = (error?: Error) => void;

/** The error a connection ended with, under the code Node gives it. */
function failure(text: string) {
  const code = /^E[A-Z]+(?=: )/.exec(text)?.[0];
  return Object.assign(new Error(text), code === undefined ? {} : { code });
}

export class Socket extends EventEmitter {
  destroyed = false;
  connecting = false;
  remoteAddress: string | undefined;
  localAddress: string | undefined;
  #connection: number | undefined;
  // Its events come as the call that opened it, as Node's do.
  #call: unknown;
  /** What was written before it was open. */
  #waiting: { bytes: Uint8Array; written: Written | undefined }[] = [];
  #idle: { ms: number; timer?: ReturnType<typeof setTimeout> } = { ms: 0 };
  /** What came while it was paused, in order. */
  #held: (() => void)[] | undefined;

  connect(
    { host, port }: { host: string; port: number },
    connected?: () => void,
  ) {
    if (this.#connection !== undefined) {
      throw new Error("A box's Socket connects once");
    }
    if (connected) this.once("connect", connected);
    this.connecting = true;
    this.#touch();
    this.#call = currentCall();
    this.#connection = box.connect(host, port);
    links.set(this.#connection, {
      connected: (address) =>
        runAs(this.#call, () => {
          this.connecting = false;
          this.remoteAddress = host;
          this.localAddress = address;
          this.#touch();
          const waiting = this.#waiting;
          this.#waiting = [];
          for (const { bytes, written } of waiting) this.write(bytes, written);
          this.emit("connect");
        }),
      data: (bytes) =>
        this.#come(() => {
          this.#touch();
          this.emit("data", bufferOf(bytes));
        }),
      closed: (error) =>
        this.#come(() => {
          if (error === undefined) this.emit("end");
          this.destroy(error === undefined ? undefined : failure(error));
        }),
    });
    return this;
  }

  #come(event: () => void) {
    if (this.#held) this.#held.push(event);
    else runAs(this.#call, event);
  }

  /** Holds back what arrives. The device can go on sending meanwhile. */
  pause() {
    this.#held ??= [];
    return this;
  }

  resume() {
    queueMicrotask(() => {
      const held = this.#held;
      this.#held = undefined;
      while (held?.length) {
        const event = held.shift()!;
        if (this.destroyed) return;
        runAs(this.#call, event);
        if (this.#held) {
          this.#held = [...held, ...this.#held];
          return;
        }
      }
    });
    return this;
  }

  /** Emits `timeout` once nothing went either way for so long; 0 stops it. */
  setTimeout(ms: number, timedOut?: () => void) {
    this.#idle.ms = ms;
    if (timedOut) {
      if (ms > 0) this.once("timeout", timedOut);
      else this.off("timeout", timedOut);
    }
    this.#touch();
    return this;
  }

  #touch() {
    const { ms, timer } = this.#idle;
    clearTimeout(timer);
    if (ms > 0 && !this.destroyed) {
      this.#idle.timer = setTimeout(() => this.emit("timeout"), ms);
    }
  }

  /** The box always sends at once. */
  setNoDelay(_noDelay?: boolean) {
    return this;
  }

  /**
   * A box asks no device whether it is still there: an app that has to know
   * asks it in the device's own way.
   */
  setKeepAlive(_keepAlive?: boolean, _afterMs?: number) {
    return this;
  }

  /**
   * `written` hears once the box has the bytes, or that they go nowhere. The
   * box closes a connection whose device leaves too much of them waiting.
   */
  write(bytes: Uint8Array, written?: Written) {
    if (!(bytes instanceof Uint8Array)) {
      throw new TypeError("A box's Socket writes only bytes");
    }
    if (this.connecting) {
      this.#waiting.push({ bytes, written });
      return true;
    }
    if (this.destroyed || this.#connection === undefined) {
      this.#refuse(written);
      return false;
    }
    this.#touch();
    box.write(this.#connection, bytes);
    if (written) queueMicrotask(written);
    return true;
  }

  #refuse(written: Written | undefined) {
    const error = Object.assign(new Error("The connection is over"), {
      code: "ERR_STREAM_DESTROYED",
    });
    if (written) queueMicrotask(() => written(error));
  }

  /** Lets go of the connection. Its last events come after the code now running. */
  destroy(error?: Error) {
    if (this.destroyed) return this;
    this.destroyed = true;
    this.connecting = false;
    this.#held = undefined;
    this.#touch();
    if (this.#connection !== undefined && links.delete(this.#connection)) {
      box.close(this.#connection);
    }
    for (const { written } of this.#waiting) this.#refuse(written);
    this.#waiting = [];
    runAs(this.#call, () =>
      queueMicrotask(() => {
        if (error) this.emit("error", error);
        this.emit("close", error !== undefined);
      }),
    );
    return this;
  }
}

export const createConnection = (to: { host: string; port: number }) =>
  new Socket().connect(to);

/** Whether the text is an IPv6 address, as a URL has it between brackets. */
export const isIPv6 = (text: string) =>
  /^[\da-f:.]+$/i.test(text) && box.parseUrl(`http://[${text}]/`) !== null;
