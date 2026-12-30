import { BoxBuffer } from "./box-buffer.js";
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
  BoxAbortSignal,
  boxConsole,
  BoxDOMException,
  BoxTextDecoder,
  BoxTextEncoder,
  BoxURL,
  performance,
  structuredClone,
} from "./box-web.js";
import { BoxWebSocket } from "./box-websocket.js";

// Puts the replacements on the engine's global before anything else in the
// bundle runs.

const timers = new Map<number, () => void>();

/** What Node's `setTimeout` answers: a box runs on without its timers. */
class BoxTimer {
  /** The box's timer it waits for: an interval waits for one after another. */
  constructor(public id: number) {}
  ref() {
    return this;
  }
  unref() {
    return this;
  }
}

function start(work: () => void, ms: number) {
  const call = currentCall();
  const id = box.setTimer(ms);
  timers.set(id, () => runAs(call, work));
  return id;
}

const setTimeout = (
  work: (...args: unknown[]) => void,
  ms = 0,
  ...args: unknown[]
) => new BoxTimer(start(() => work(...args), ms));

function setInterval(
  work: (...args: unknown[]) => void,
  ms = 0,
  ...args: unknown[]
) {
  // As Node's, so that one of 0 ms leaves room for anything else.
  const every = ms >= 1 ? ms : 1;
  const run = () => {
    timer.id = start(run, every);
    work(...args);
  };
  const timer = new BoxTimer(start(run, every));
  return timer;
}

/** Clears an interval too, as Node's and the web's do. */
function clearTimeout(timer: BoxTimer | null | undefined) {
  if (timer && timers.delete(timer.id)) box.clearTimer(timer.id);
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
  AbortSignal: BoxAbortSignal,
  DOMException: BoxDOMException,
  TextDecoder: BoxTextDecoder,
  TextEncoder: BoxTextEncoder,
  performance,
  structuredClone,
  WebSocket: BoxWebSocket,
});
addLanguages();
