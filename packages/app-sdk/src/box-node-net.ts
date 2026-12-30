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
  #connection: number | undefined;
  // Its events come as the call that opened it, as Node's do.
  #call: unknown;
  /** What was written before it was open. */
  #waiting: { bytes: Uint8Array; written: Written | undefined }[] = [];

  connect({ host, port }: { host: string; port: number }) {
    if (this.#connection !== undefined) {
      throw new Error("A box's Socket connects once");
    }
    this.connecting = true;
    this.#call = currentCall();
    this.#connection = box.connect(host, port);
    links.set(this.#connection, {
      connected: () =>
        runAs(this.#call, () => {
          this.connecting = false;
          const waiting = this.#waiting;
          this.#waiting = [];
          for (const { bytes, written } of waiting) this.write(bytes, written);
          this.emit("connect");
        }),
      data: (bytes) =>
        runAs(this.#call, () => this.emit("data", bufferOf(bytes))),
      closed: (error) =>
        runAs(this.#call, () => {
          if (error === undefined) this.emit("end");
          this.destroy(error === undefined ? undefined : failure(error));
        }),
    });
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
