import type {
  Language,
  RunStatus,
  WorkflowInfo,
  WorkflowRunInfo,
} from "@meetsanctum/app-sdk";
import {
  calendarDaysBetween,
  type HomeClock,
} from "@meetsanctum/app-sdk/clock";

import { automationsWords } from "./words";
import type { SaidDay } from "./words.en";

// The words Automations uses for when things run: one word and one icon for
// each state, the same in the list and the history. Ran, Skipped, Failed,
// Next, Off, Can't run. Days are said in the clock's language.

export type StatusKind =
  "ran" | "skipped" | "failed" | "next" | "off" | "problem";

const daysFrom = (clock: HomeClock, at: Date, now: Date) =>
  calendarDaysBetween(now.getTime(), at.getTime(), clock.timeZone);

/** A day on the home clock as people say it, first in a sentence and inside one. */
function saidDay(clock: HomeClock, at: Date, now: Date): SaidDay {
  const words = automationsWords[clock.language];
  const days = daysFrom(clock, at, now);
  const said = (key: "today" | "yesterday" | "tomorrow") => ({
    first: words.dayFirst[key],
    inside: words.day[key],
  });
  if (days === 0) return said("today");
  if (days === -1) return said("yesterday");
  if (days === 1) return said("tomorrow");
  const weekday = clock.longWeekdayText(at);
  if (days < 0 && days > -7) {
    return {
      first: words.dayFirst.last(weekday),
      inside: words.day.last(weekday),
    };
  }
  if (days > 0 && days < 7) return { first: weekday, inside: weekday };
  if (days === 7) {
    return {
      first: words.dayFirst.next(weekday),
      inside: words.day.next(weekday),
    };
  }
  const day = clock.dayText(at);
  return { first: day, inside: day };
}

/** A day on the home clock as people say it: today, yesterday, tomorrow, Monday, 28 Oct. */
export function dayWords(clock: HomeClock, at: Date, now: Date) {
  return saidDay(clock, at, now).inside;
}

/** A run's moment: Today at 07:30, Wednesday at 07:30. */
export function momentWords(clock: HomeClock, at: Date, now: Date) {
  return automationsWords[clock.language].moment(
    saidDay(clock, at, now),
    clock.timeText(at),
  );
}

const runStatuses: Record<
  RunStatus,
  {
    kind: StatusKind;
    word: "ran" | "failed" | "skipped" | "stopped" | "running" | "waiting";
  }
> = {
  succeeded: { kind: "ran", word: "ran" },
  failed: { kind: "failed", word: "failed" },
  partial: { kind: "failed", word: "failed" },
  skipped: { kind: "skipped", word: "skipped" },
  cancelled: { kind: "skipped", word: "stopped" },
  running: { kind: "next", word: "running" },
  queued: { kind: "next", word: "waiting" },
};

/**
 * What the list says about a workflow on the right of its row: why it can't
 * run, that it's off, the home's next run, how its latest run went today,
 * when it runs next, or when it last ran.
 */
export function listStatus(
  clock: HomeClock,
  workflow: Pick<
    WorkflowInfo,
    "problems" | "enabled" | "lastRun" | "nextRun" | "id"
  >,
  options: { now: Date; nextId?: string },
): { kind: StatusKind | null; text: string; ink?: boolean } | null {
  const words = automationsWords[clock.language];
  const { now } = options;
  if (workflow.problems.length > 0) return null;
  if (!workflow.enabled) return { kind: "off", text: words.status.off };
  if (workflow.nextRun && options.nextId === workflow.id) {
    return {
      kind: "next",
      text: words.nextAtTime(clock.timeText(new Date(workflow.nextRun))),
      ink: true,
    };
  }
  const last = workflow.lastRun;
  const outcome = last && runStatuses[last.status];
  if (outcome?.word === "running" || outcome?.word === "waiting") {
    return { kind: outcome.kind, text: words.status[outcome.word] };
  }
  const lastAt = last && new Date(last.at);
  if (outcome && lastAt && daysFrom(clock, lastAt, now) === 0) {
    return {
      kind: outcome.kind,
      text: words.statusOn[outcome.word](saidDay(clock, lastAt, now)),
    };
  }
  if (workflow.nextRun) {
    const next = new Date(workflow.nextRun);
    return {
      kind: null,
      text:
        daysFrom(clock, next, now) === 0
          ? words.laterToday
          : saidDay(clock, next, now).first,
    };
  }
  if (outcome && lastAt)
    return {
      kind: outcome.kind === "ran" ? null : outcome.kind,
      text: words.statusOn[outcome.word](saidDay(clock, lastAt, now)),
    };
  return null;
}

/** The workflow the home runs next, for the list's one Next. */
export function nextOf(workflows: readonly WorkflowInfo[]) {
  return workflows
    .filter(
      (each) => each.enabled && each.problems.length === 0 && each.nextRun,
    )
    .sort((a, b) => a.nextRun!.localeCompare(b.nextRun!))[0];
}

/** A run's headline in the history and the kind of its icon. */
export function runWords(
  language: Language,
  run: Pick<
    WorkflowRunInfo,
    "status" | "reason" | "steps" | "startedBy" | "startedOn"
  >,
  personName: (id: string) => string | undefined,
): { kind: StatusKind; text: string; by?: string } {
  const words = automationsWords[language];
  const by = run.startedBy
    ? personName(run.startedBy)
    : (run.startedOn ?? undefined);
  const reason = run.reason ?? "";
  const because = Object.hasOwn(words.runReasons, reason)
    ? words.runReasons[reason as keyof typeof words.runReasons]
    : undefined;
  switch (run.status) {
    case "skipped":
      return {
        kind: "skipped",
        text: because ?? words.status.skipped,
      };
    case "cancelled":
      return {
        kind: "skipped",
        text: because ?? words.status.stopped,
      };
    case "partial": {
      const steps = run.steps.filter((step) => step.kind === "step");
      const failed = steps.filter((step) => step.status === "failed").length;
      return {
        kind: "failed",
        text: words.stepsFailed(failed, steps.length),
      };
    }
    case "failed":
      return { kind: "failed", text: words.itFailed };
    case "queued":
      return { kind: "next", text: words.status.waiting };
    case "running":
      return { kind: "next", text: words.status.running };
    default:
      return run.startedBy
        ? by
          ? { kind: "ran", text: words.runBy, by }
          : { kind: "ran", text: words.runByHand }
        : run.startedOn
          ? { kind: "ran", text: words.runOn(run.startedOn) }
          : { kind: "ran", text: words.status.ran };
  }
}
