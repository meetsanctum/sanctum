import { box } from "./box-host.js";
import { dateTimeFormat } from "./box-intl.js";
import {
  currentCall,
  FollowingPromise,
  queueMicrotask,
  runAs,
} from "./box-promises.js";
import {
  BoxAbortController,
  BoxBuffer,
  boxConsole,
  BoxURL,
} from "./box-web.js";

// Puts the replacements on the engine's global before anything else in the
// bundle runs.

const timers = new Map<number, () => void>();

function setTimeout(
  work: (...args: unknown[]) => void,
  ms = 0,
  ...args: unknown[]
) {
  const call = currentCall();
  const timer = box.setTimer(ms);
  timers.set(timer, () => runAs(call, () => work(...args)));
  return timer;
}

function clearTimeout(timer: number | undefined) {
  if (timer !== undefined && timers.delete(timer)) box.clearTimer(timer);
}

/** Runs the work of a timer that ran out. */
export function timerRan(timer: number) {
  const work = timers.get(timer);
  timers.delete(timer);
  work?.();
}

Object.assign(globalThis, {
  Promise: FollowingPromise,
  queueMicrotask,
  setTimeout,
  clearTimeout,
  console: boxConsole,
  Buffer: BoxBuffer,
  URL: BoxURL,
  AbortController: BoxAbortController,
  Intl: { DateTimeFormat: dateTimeFormat },
});
