import type { RequestReply } from "@meetsanctum/app-sdk";

import type { EvalCase, Expected, Range } from "./assistant-cases.js";

// How the behaviour eval judges one case, from the home's states before and
// after, the reply and the tool calls: each check passes or fails with why,
// so a run's report says what went wrong, not only that something did.

/** A device as the eval reads it: its room, and each capability's state. */
export type DeviceShown = {
  name: string;
  room: string | null;
  states: Record<string, Record<string, unknown> | null>;
};

export type ToolCall = { name: string; input: unknown; isError: boolean };

export type Check = { name: string; passed: boolean; why?: string };

export type Graded = {
  passed: boolean;
  checks: Check[];
  // The devices it changed, by name.
  changed: string[];
};

const isRange = (value: unknown): value is Range =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length > 0 &&
  Object.keys(value).every((key) => key === "min" || key === "max");

function fieldMatches(actual: unknown, expected: unknown) {
  if (isRange(expected)) {
    return (
      typeof actual === "number" &&
      (expected.min === undefined || actual >= expected.min) &&
      (expected.max === undefined || actual <= expected.max)
    );
  }
  return JSON.stringify(actual) === JSON.stringify(expected);
}

/** Whether one of its capabilities' states has every field as asked. */
function endsAs(device: DeviceShown, expected: Expected) {
  return Object.values(device.states).some(
    (state) =>
      state !== null &&
      Object.entries(expected).every(([field, value]) =>
        fieldMatches(state[field], value),
      ),
  );
}

const shown = (device: DeviceShown | undefined) =>
  device ? JSON.stringify(Object.values(device.states)) : "missing";

/** Whether a reply asks one question back, with at most a line around it. */
const asksOnce = (text: string) => (text.match(/\?/gu) ?? []).length === 1;

export function grade(
  asked: EvalCase,
  before: ReadonlyMap<string, DeviceShown>,
  after: ReadonlyMap<string, DeviceShown>,
  reply: RequestReply | null,
): Graded {
  const checks: Check[] = [];
  const changed = [...after.keys()].filter(
    (name) => shown(before.get(name)) !== shown(after.get(name)),
  );
  const { expect } = asked;
  const text = reply?.text ?? "";

  // The reply: the chime alone, a question, words, or a problem.
  const kind = !reply
    ? "none"
    : reply.confirmation
      ? "done"
      : reply.problem
        ? "problem"
        : asksOnce(text) && changed.length === 0
          ? "question"
          : "words";
  const replyFits =
    expect.reply === "done or words"
      ? kind === "done" || kind === "words"
      : kind === expect.reply;
  checks.push({
    name: "reply",
    passed: replyFits,
    ...(replyFits
      ? {}
      : {
          why: `expected ${expect.reply}, got ${kind}: ${text || "no reply"}`,
        }),
  });

  // What must have changed, and how.
  for (const [name, expected] of Object.entries(expect.ends ?? {})) {
    const device = after.get(name);
    const passed = device !== undefined && endsAs(device, expected);
    checks.push({
      name: `ends ${name}`,
      passed,
      ...(passed
        ? {}
        : {
            why: `expected ${JSON.stringify(expected)}, got ${shown(device)}`,
          }),
    });
  }

  // A wish's room: something changed there.
  for (const room of expect.choosesIn ?? []) {
    const passed = changed.some((name) => after.get(name)?.room === room);
    checks.push({
      name: `chooses in ${room}`,
      passed,
      ...(passed ? {} : { why: "nothing in the room changed" }),
    });
  }

  // Nothing widened: every other device stays as it was.
  const allowed = (name: string) =>
    name in (expect.ends ?? {}) ||
    (expect.choosesIn ?? []).includes(after.get(name)?.room ?? "");
  const widened = changed.filter((name) => !allowed(name));
  checks.push({
    name: "nothing else changed",
    passed: widened.length === 0,
    ...(widened.length === 0 ? {} : { why: widened.join(", ") }),
  });

  for (const words of expect.mentions ?? []) {
    const passed = text.toLowerCase().includes(words.toLowerCase());
    checks.push({
      name: `mentions ${words}`,
      passed,
      ...(passed ? {} : { why: text || "no reply" }),
    });
  }

  return { passed: checks.every(({ passed }) => passed), checks, changed };
}
