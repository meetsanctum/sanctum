import type { RequestStep, RequestStepIcon } from "@meetsanctum/app-sdk";

// What the line above a reply says of the steps the Assistant listed: how
// many things it changed, counting each device it changed and each change
// that names none (a mood, an announcement) once; what it only looked at;
// what didn't work; and the icons of what it touched, each once, in order.

type Action = Extract<RequestStep, { kind: "action" }>;

export type ActionsSummary = {
  changed: number;
  /** What it only looked at, where it changed nothing. */
  checked: Action[];
  failed: number;
  icons: RequestStepIcon[];
  /** Whether it did anything to list: thinking alone is nothing. */
  acted: boolean;
  thought: boolean;
};

const iconKey = (icon: RequestStepIcon) =>
  icon.kind === "app" ? `app ${icon.app}` : `category ${icon.category}`;

/** The most icons the line shows. */
export const iconsShown = 4;

export function summarize(steps: readonly RequestStep[]): ActionsSummary {
  let changed = 0;
  let failed = 0;
  const checked: Action[] = [];
  const icons = new Map<string, RequestStepIcon>();
  let thought = false;
  let acted = false;
  for (const step of steps) {
    if (step.kind === "thinking") {
      thought = true;
      continue;
    }
    acted = true;
    if (step.icon && icons.size < iconsShown) {
      icons.set(iconKey(step.icon), step.icon);
    }
    const devices = step.devices ?? [];
    const missed = devices.filter((device) => device.failed).length;
    failed += missed || (step.state === "failed" ? 1 : 0);
    if (step.does === "check") {
      if (step.state !== "failed") checked.push(step);
      continue;
    }
    changed +=
      devices.length > 0
        ? devices.length - missed || (step.changed ? 1 : 0)
        : step.state === "done" || step.changed
          ? 1
          : 0;
  }
  return {
    changed,
    checked: changed > 0 ? [] : checked,
    failed,
    icons: [...icons.values()],
    acted,
    thought,
  };
}
