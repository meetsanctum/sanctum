import type { CallStore } from "./runner-calls.js";

// Follows the call in progress across waits, as AsyncLocalStorage does for
// Node. A wait is a `then`, so box-build compiles every `async` function into
// promises: an engine's own `await` passes by `then`. A reaction runs as the
// call that registered it, and a thenable's `then` as the call that handed it
// over, which covers Drizzle's queries, `Promise.all` and their like.

const NativePromise = Promise;
let current: unknown;

/** Runs `work` as `call`, then goes back to the call before. */
export function runAs<T>(call: unknown, work: () => T): T {
  const before = current;
  current = call;
  try {
    return work();
  } finally {
    current = before;
  }
}

/** The call in progress. */
export const currentCall = () => current;

/** The calls one box's runner keeps: a box has one. */
export const callStore = <T>(): CallStore<T> => ({
  run: runAs,
  getStore: () => current as T | undefined,
});

export function queueMicrotask(work: () => void) {
  const call = current;
  void NativePromise.resolve().then(() => runAs(call, work));
}

// The engine calls a foreign thenable's `then` in a job of its own, which
// knows no call, so it is taken on here as the call that has it now.
function followed(value: unknown) {
  if (
    current === undefined ||
    value instanceof FollowingPromise ||
    typeof (value as PromiseLike<unknown> | null)?.then !== "function"
  ) {
    return value;
  }
  return new FollowingPromise((resolve, reject) =>
    queueMicrotask(() => {
      try {
        (value as PromiseLike<unknown>).then(resolve, reject);
      } catch (error) {
        reject(error);
      }
    }),
  );
}

const boundTo = (call: unknown, callback: unknown) =>
  typeof callback === "function"
    ? (value: unknown) => runAs(call, () => followed(callback(value)))
    : callback;

/** The box's `Promise`. */
export class FollowingPromise<T> extends NativePromise<T> {
  constructor(
    executor: (
      resolve: (value: T | PromiseLike<T>) => void,
      reject: (reason?: unknown) => void,
    ) => void,
  ) {
    super((resolve, reject) =>
      executor(
        (value) => resolve(followed(value) as T | PromiseLike<T>),
        reject,
      ),
    );
  }

  // Outside any call there is nothing to carry.
  override then<Value = T, Failure = never>(
    onFulfilled?: ((value: T) => Value | PromiseLike<Value>) | null,
    onRejected?: ((reason: unknown) => Failure | PromiseLike<Failure>) | null,
  ): Promise<Value | Failure> {
    const call = current;
    if (call === undefined) return super.then(onFulfilled, onRejected);
    return super.then(
      boundTo(call, onFulfilled) as typeof onFulfilled,
      boundTo(call, onRejected) as typeof onRejected,
    );
  }
}
