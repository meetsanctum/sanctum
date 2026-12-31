import { abortError, type BoxAbortSignal } from "./box-web.js";

// What a box's bundle gets for "node:timers/promises".

function wait<T>(
  ms?: number,
  value?: T,
  { signal }: { signal?: BoxAbortSignal } = {},
) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve(value as T);
    }, ms);
    function stop() {
      clearTimeout(timer);
      reject(abortError(signal!));
    }
    signal?.addEventListener("abort", stop);
  });
}

const setImmediate = <T>(value?: T) => wait(0, value);

export { setImmediate, wait as setTimeout };
