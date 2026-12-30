import { box } from "./box-host.js";
import { addLanguages } from "./box-intl.js";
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
import { BoxWebSocket } from "./box-websocket.js";

// Puts the replacements on the engine's global before anything else in the
// bundle runs.

const timers = new Map<number, () => void>();
/** The timer each interval waits for, by the interval's id: its first one's. */
const intervals = new Map<number, number>();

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

function setInterval(
  work: (...args: unknown[]) => void,
  ms = 0,
  ...args: unknown[]
) {
  // As Node's, so that one of 0 ms leaves room for anything else.
  const every = ms >= 1 ? ms : 1;
  const id = setTimeout(run, every);
  function run() {
    intervals.set(id, setTimeout(run, every));
    work(...args);
  }
  intervals.set(id, id);
  return id;
}

/** Clears an interval too, as Node's and the web's do. */
function clearTimeout(id: number | undefined) {
  if (id === undefined) return;
  const timer = intervals.get(id) ?? id;
  intervals.delete(id);
  if (timers.delete(timer)) box.clearTimer(timer);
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
  setInterval,
  clearInterval: clearTimeout,
  console: boxConsole,
  Buffer: BoxBuffer,
  URL: BoxURL,
  AbortController: BoxAbortController,
  WebSocket: BoxWebSocket,
});
addLanguages();
