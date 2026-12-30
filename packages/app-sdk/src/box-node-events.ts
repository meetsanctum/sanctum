import { abortError, type BoxAbortSignal } from "./box-web.js";

// What a box's bundle gets for "node:events".

type Listener = (...args: any[]) => void;
type Entry = { listener: Listener; isOnce: boolean; fired?: boolean };

export class EventEmitter {
  // Each list is replaced, not changed, so an event goes to those who listened
  // as it came.
  readonly #entries = new Map<string | symbol, readonly Entry[]>();

  #add(name: string | symbol, listener: Listener, isOnce: boolean) {
    if (typeof listener !== "function") {
      throw new TypeError("An event's listener is a function");
    }
    const entries = this.#entries.get(name) ?? [];
    this.#entries.set(name, [...entries, { listener, isOnce }]);
    return this;
  }

  on(name: string | symbol, listener: Listener) {
    return this.#add(name, listener, false);
  }

  once(name: string | symbol, listener: Listener) {
    return this.#add(name, listener, true);
  }

  /** Takes away the one added last, where it was added more than once. */
  off(name: string | symbol, listener: Listener) {
    const entries = this.#entries.get(name) ?? [];
    this.#remove(
      name,
      entries.filter((entry) => entry.listener === listener).at(-1),
    );
    return this;
  }

  #remove(name: string | symbol, entry: Entry | undefined) {
    const entries = this.#entries.get(name)?.filter((one) => one !== entry);
    if (entries?.length) this.#entries.set(name, entries);
    else this.#entries.delete(name);
  }

  removeAllListeners(name?: string | symbol) {
    if (name === undefined) this.#entries.clear();
    else this.#entries.delete(name);
    return this;
  }

  /** Answers whether anyone listened. An error that nobody hears is thrown. */
  emit(name: string | symbol, ...args: unknown[]) {
    const entries = this.#entries.get(name);
    if (!entries) {
      if (name === "error") throw args[0];
      return false;
    }
    for (const entry of entries) {
      if (entry.isOnce) {
        if (entry.fired) continue;
        entry.fired = true;
        this.#remove(name, entry);
      }
      entry.listener.apply(this, args);
    }
    return true;
  }

  listenerCount(name: string | symbol) {
    return this.#entries.get(name)?.length ?? 0;
  }

  /** Node warns past so many. A box doesn't. */
  setMaxListeners(_count: number) {
    return this;
  }

  addListener(name: string | symbol, listener: Listener) {
    return this.on(name, listener);
  }

  removeListener(name: string | symbol, listener: Listener) {
    return this.off(name, listener);
  }
}

/** The next event's arguments. An error or the signal ends the wait first. */
export function once(
  emitter: EventEmitter,
  name: string | symbol,
  { signal }: { signal?: BoxAbortSignal } = {},
) {
  return new Promise<unknown[]>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const heard = (...args: unknown[]) => {
      stop();
      resolve(args);
    };
    const failed = (error: unknown) => {
      stop();
      reject(error);
    };
    const aborted = () => failed(abortError(signal!));
    const stop = () => {
      emitter.off(name, heard);
      emitter.off("error", failed);
      signal?.removeEventListener("abort", aborted);
    };
    emitter.once(name, heard);
    if (name !== "error") emitter.once("error", failed);
    signal?.addEventListener("abort", aborted);
  });
}
