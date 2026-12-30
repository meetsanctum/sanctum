// What the catalog apps' tests use of Vitest, small enough to run in a box.
// The expectations and spies are Vitest's own, so they judge the same. The
// tests run one after another, and `run` tells how each one went.

import "./globals.mjs";

import {
  ASYMMETRIC_MATCHERS_OBJECT,
  chai,
  customMatchers,
  getState,
  GLOBAL_EXPECT,
  JestAsymmetricMatchers,
  JestChaiExpect,
  JestExtend,
  setState,
} from "@vitest/expect";
import { fn, restoreAllMocks, spyOn } from "@vitest/spy";

chai.use(JestExtend);
chai.use(JestChaiExpect);
chai.use(JestAsymmetricMatchers);

export const expect = (value, message) => chai.expect(value, message);
Object.assign(expect, chai.expect, globalThis[ASYMMETRIC_MATCHERS_OBJECT]);
globalThis[GLOBAL_EXPECT] = expect;
expect.getState = () => getState(expect);
expect.setState = (state) => setState(state, expect);
expect.setState({ assertionCalls: 0, expectedAssertionsNumber: null });
chai.expect.extend(expect, customMatchers);

const RealDate = Date;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(work, { timeout = 1_000, interval = 10 } = {}) {
  const since = RealDate.now();
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (RealDate.now() - since > timeout) throw error;
    }
    await wait(interval);
  }
}

// `expect.poll(read).toBe(3)`: asks again until it holds.
expect.poll = (read) =>
  new Proxy(
    {},
    {
      get:
        (_, matcher) =>
        (...wanted) =>
          until(async () => expect(await read())[matcher](...wanted)),
    },
  );

let faked;
class FakeDate extends RealDate {
  constructor(...parts) {
    super(...(parts.length ? parts : [faked]));
  }
  static now() {
    return faked;
  }
}

export const vi = {
  fn,
  spyOn,
  waitFor: until,
  // The tests fake nothing but the clock.
  useFakeTimers({ toFake }) {
    if (String(toFake) !== "Date") throw new Error("Only Date can be faked");
    faked = RealDate.now();
    globalThis.Date = FakeDate;
  },
  setSystemTime(time) {
    faked = new RealDate(time).getTime();
  },
  useRealTimers() {
    globalThis.Date = RealDate;
  },
};

const tests = [];
let suite = { name: "", before: [], after: [] };
let finishing;

export function describe(name, declare) {
  const outer = suite;
  suite = { name, outer, before: [], after: [] };
  declare();
  suite = outer;
}
export const beforeEach = (work) => suite.before.push(work);
export const afterEach = (work) => suite.after.push(work);
export const onTestFinished = (work) => finishing.push(work);
export const it = (name, work) => tests.push({ name, work, suite });
it.each = (cases) => (name, work) => {
  // As Vitest: lists are arguments only where every case is one.
  const isLists = cases.every(Array.isArray);
  cases.forEach((one, index) => {
    it(`${name} (${index})`, () => (isLists ? work(...one) : work(one)));
  });
};

const around = (suite) => (suite ? [...around(suite.outer), suite] : []);

export async function run(report) {
  for (const { name, work, suite } of tests) {
    // As between two of an app's events: a box may work for two seconds
    // without a pause, and a file's tests together may take longer.
    await wait(0);
    const suites = around(suite);
    const failures = [];
    const attempt = async (work) => {
      try {
        await work();
      } catch (error) {
        failures.push(`${error?.message ?? error}\n${error?.stack ?? ""}`);
      }
    };
    finishing = [];
    await attempt(async () => {
      for (const each of suites.flatMap(({ before }) => before)) await each();
      await work();
    });
    const after = suites.reverse().flatMap(({ after }) => after.toReversed());
    for (const each of [...after, ...finishing.reverse()]) await attempt(each);
    restoreAllMocks();
    const names = suites.reverse().map((suite) => suite.name);
    const all = [...names, name].filter(Boolean).join(" › ");
    // A log line has a limit.
    const why = failures.join("\n").slice(0, 2_000);
    report(failures.length ? `failed ${all}\n${why}` : `passed ${all}`);
  }
  report("done");
}
