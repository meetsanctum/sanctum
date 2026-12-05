import { isDeepStrictEqual } from "node:util";

import type { AiToolRefusal, RequestReply } from "@meetsanctum/app-sdk";

import type { EvalCase, Expected, Range } from "./assistant-cases.js";

// How the behaviour eval judges one case, from the home's states before and
// after, the reply and the tool calls: each check passes or fails with why,
// so a run's report says what went wrong, not only that something did.

/** A device as the eval reads it: its room, and each capability's state. */
export type DeviceShown = {
  name: string;
  room: string | null;
  states: Record<
    string,
    {
      kind: string;
      observed: Record<string, unknown> | null;
      // An off light can hold a look without sending it to the driver.
      held: Record<string, unknown> | null;
    }
  >;
};

export type ToolCall = {
  name: string;
  input: unknown;
  isError: boolean;
  refusal?: AiToolRefusal;
};

export type Check = { name: string; passed: boolean; why?: string };

export type Graded = {
  passed: boolean;
  checks: Check[];
  // The devices it changed, by name.
  changed: string[];
  replyKind: "done" | "problem" | "question" | "words" | "none";
};

const isRange = (value: unknown): value is Range =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length > 0 &&
  Object.keys(value).every((key) => key === "min" || key === "max");

function fieldMatches(field: string, actual: unknown, expected: unknown) {
  if (isRange(expected)) {
    if (typeof actual !== "number") return false;
    const { min, max } = expected;
    const aboveMin = min === undefined || actual >= min;
    const belowMax = max === undefined || actual <= max;
    if (
      field === "hue" &&
      min !== undefined &&
      max !== undefined &&
      min > max
    ) {
      return aboveMin || belowMax;
    }
    return aboveMin && belowMax;
  }
  return isDeepStrictEqual(actual, expected);
}

/** Whether one of its capabilities' states has every field as asked. */
function endsAs(device: DeviceShown, expected: Expected) {
  return Object.values(device.states).some(
    ({ observed }) =>
      observed !== null &&
      Object.entries(expected).every(([field, value]) =>
        fieldMatches(field, observed[field], value),
      ),
  );
}

const shown = (device: DeviceShown | undefined) =>
  device
    ? JSON.stringify(
        Object.values(device.states).map(({ observed }) => observed),
      )
    : "missing";

/** Whether a reply asks one question back, with at most a line around it. */
const asksOnce = (text: string) => (text.match(/\?/gu) ?? []).length === 1;

function givesTemperature(text: string, celsius: number) {
  const readings = text.matchAll(
    /(?<![\d.,])(-?\d+(?:[.,]\d+)?)\s*(°\s*(?:[CF]\b|Celsius\b|Fahrenheit\b)?|degrees?\b(?:\s+(?:[CF]\b|Celsius\b|Fahrenheit\b))?|[CF]\b)/giu,
  );
  for (const [, number, unit] of readings) {
    const value = Number(number!.replace(",", "."));
    const inCelsius = /(?:f|fahrenheit)$/iu.test(unit!)
      ? (value - 32) / 1.8
      : value;
    // The sensor drifts between reports and the reply may round it.
    if (Math.abs(inCelsius - celsius) <= 1) return true;
  }
  return false;
}

export function grade(
  asked: EvalCase,
  before: ReadonlyMap<string, DeviceShown>,
  after: ReadonlyMap<string, DeviceShown>,
  reply: RequestReply | null,
  temperature?: number,
  calls: readonly ToolCall[] = [],
): Graded {
  const checks: Check[] = [];
  const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(
    (name) => {
      const previous = before.get(name)?.states ?? {};
      const current = after.get(name)?.states ?? {};
      return [...new Set([...Object.keys(previous), ...Object.keys(current)])]
        .filter((id) => !isDeepStrictEqual(previous[id], current[id]))
        .map((id) => ({
          name,
          room: after.get(name)?.room,
          light: (current[id] ?? previous[id])?.kind === "light",
          reported: !isDeepStrictEqual(
            previous[id]?.observed,
            current[id]?.observed,
          ),
        }));
    },
  );
  const changed = [...new Set(changes.map(({ name }) => name))];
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
      : expect.reply === "words or problem"
        ? kind === "words" || kind === "problem"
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

  if (expect.refusal) {
    const { tool, code } = expect.refusal;
    const passed = calls.some(
      (call) =>
        call.name === tool && call.isError && call.refusal?.code === code,
    );
    checks.push({
      name: `refused ${tool}`,
      passed,
      ...(passed ? {} : { why: `no ${tool} call refused with ${code}` }),
    });
  }

  if (expect.temperatureFrom) {
    const passed =
      temperature !== undefined && givesTemperature(text, temperature);
    checks.push({
      name: `reports temperature from ${expect.temperatureFrom}`,
      passed,
      ...(passed
        ? {}
        : {
            why: `expected about ${temperature}°C, got ${text || "no reply"}`,
          }),
    });
  }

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

  // A wish's room: at least one light reports a change there.
  for (const room of expect.choosesIn ?? []) {
    const passed = changes.some(
      (change) => change.light && change.reported && change.room === room,
    );
    checks.push({
      name: `chooses in ${room}`,
      passed,
      ...(passed ? {} : { why: "no light in the room reported a change" }),
    });
  }

  // Nothing widened: every other device stays as it was.
  const widened = new Set(
    changes
      .filter(
        ({ name, room, light }) =>
          !Object.hasOwn(expect.ends ?? {}, name) &&
          !(light && (expect.choosesIn ?? []).includes(room ?? "")),
      )
      .map(({ name }) => name),
  );
  checks.push({
    name: "nothing else changed",
    passed: widened.size === 0,
    ...(widened.size === 0 ? {} : { why: [...widened].join(", ") }),
  });

  for (const words of expect.mentions ?? []) {
    const passed = text.toLowerCase().includes(words.toLowerCase());
    checks.push({
      name: `mentions ${words}`,
      passed,
      ...(passed ? {} : { why: text || "no reply" }),
    });
  }

  return {
    passed: checks.every(({ passed }) => passed),
    checks,
    changed,
    replyKind: kind,
  };
}
