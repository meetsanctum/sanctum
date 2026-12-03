import { useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import type {
  AppFailure,
  AppGoBack,
  AppInfo,
  AppRunning,
  Language,
  ManifestInfo,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { number } from "@meetsanctum/app-sdk/words";
import { cn } from "cn";
import {
  Cpu,
  Database,
  Gauge,
  RotateCw,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { canGoBack, dayWords } from "./app-go-back";
import { appStateWords } from "./app-state-words";
import { appsWords } from "./apps-words";
import { clockTime } from "./attention";
import { Section } from "./components";
import { coreJson } from "./core-fetch";
import { statusWords } from "./status-words";
import { formatBytes } from "./system-status";
import { everyWhileShown } from "./while-shown";

// How an app in its own container is running, near the end of its settings.
// It's for when something is wrong: its head and notice already say its
// state. Figures come with their words, never a bar alone, and a dash stands
// for one the home can't give.

const refreshMs = 5_000;
// In whole ones, as its limit is, so a figure that moves a little stays put.
const mebibyte = 1024 * 1024;
const noFigure = "—";

function useRunning(app: AppInfo) {
  const [running, setRunning] = useState<AppRunning | null>(null);
  const path = `/api/apps/${encodeURIComponent(app.id)}/running`;
  // Asked again at once as its state changes.
  useEffect(() => {
    let isCurrent = true;
    let isLoading = false;
    const controller = new AbortController();
    const load = async () => {
      if (isLoading) return;
      isLoading = true;
      try {
        const next = await coreJson<{ running: AppRunning | null }>(path, {
          signal: controller.signal,
        });
        if (isCurrent) setRunning(next.running);
      } catch {
        // Asked again in a moment.
      } finally {
        isLoading = false;
      }
    };
    void load();
    const stopPolling = everyWhileShown(refreshMs, () => void load());
    return () => {
      isCurrent = false;
      stopPolling();
      controller.abort();
    };
  }, [path, app.state]);
  return running;
}

/** "Under 1%", "12%": a percentage of one core. */
export function processorWords(language: Language, share: number | null) {
  if (share === null) return noFigure;
  return share < 1
    ? appsWords[language].running.underOnePercent
    : number(language, Math.round(share) / 100, { style: "percent" });
}

function lastRestartWords(
  clock: HomeClock,
  last: { at: string; failure: AppFailure },
) {
  const words = appsWords[clock.language].running;
  const failure = appStateWords[clock.language].failuresInline[last.failure];
  const time = clockTime(clock, last.at);
  return clock.date(new Date(last.at)) === clock.date()
    ? words.lastToday(time, failure)
    : words.lastOn(dayWords(clock, last.at), time, failure);
}

/**
 * What the home remembers, in the clock's language: failures don't outlive
 * Sanctum's own restart.
 */
export function restartsWords(
  clock: HomeClock,
  name: string,
  restarts: AppRunning["restarts"] | undefined,
) {
  const words = appsWords[clock.language].running;
  return {
    figure: restarts?.recent ? words.recent(restarts.recent) : words.noneLately,
    line: restarts?.last
      ? lastRestartWords(clock, restarts.last)
      : words.onlyItRestarts(name),
  };
}

function RunningRow(props: {
  icon: LucideIcon;
  title: string;
  line: string;
  figure?: string;
  problem?: boolean;
  children?: ReactNode;
}) {
  const { icon: Icon } = props;
  return (
    <li className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span className="text-sm font-medium">{props.title}</span>
        <span
          className={cn(
            "text-[13px] leading-[18px] font-medium text-muted-foreground",
            props.problem && "text-destructive",
          )}
        >
          {props.line}
        </span>
        {props.children}
      </span>
      {props.figure && (
        <span className="shrink-0 text-sm font-medium tabular-nums">
          {props.figure}
        </span>
      )}
    </li>
  );
}

export function AppRunningSection(props: {
  app: AppInfo;
  manifest: ManifestInfo;
  lastUpdate: AppGoBack | null;
}) {
  const clock = useHomeClock();
  const { language, words: all } = useWords(appsWords);
  const words = all.running;
  const memoryTitle = useWords(statusWords).words.tiles.memory;
  const { app, manifest, lastUpdate } = props;
  const running = useRunning(app);
  const limitMb = manifest.runtime.memory;
  const memory = running?.memoryBytes ?? null;
  const share = memory === null ? 0 : memory / (limitMb * mebibyte);
  const restarts = restartsWords(clock, app.name, running?.restarts);
  return (
    <div lang={language} className="contents">
      <Section id="app-running" title={words.title}>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          <RunningRow
            icon={Gauge}
            title={memoryTitle}
            line={words.memoryLimit(limitMb)}
            figure={
              memory === null ? noFigure : `${Math.round(memory / mebibyte)} MB`
            }
          >
            <span
              aria-hidden="true"
              data-testid="memory-bar"
              className="mt-2 block h-2 max-w-80 overflow-hidden rounded-xs bg-foreground/8"
            >
              <span
                className="block h-full bg-foreground/60"
                style={{ width: `${Math.min(share, 1) * 100}%` }}
              />
            </span>
          </RunningRow>
          <RunningRow
            icon={Cpu}
            title={words.processor}
            line={words.halfCore}
            figure={processorWords(language, running?.processor ?? null)}
          />
          <RunningRow
            icon={RotateCw}
            title={words.restarts}
            line={restarts.line}
            figure={restarts.figure}
            problem={app.state === "failed"}
          />
          <RunningRow
            icon={Database}
            title={words.data}
            line={words.dataLimit(manifest.runtime.data)}
            figure={
              running?.dataBytes == null
                ? noFigure
                : formatBytes(language, running.dataBytes)
            }
          />
          {lastUpdate && canGoBack(app) && (
            <RunningRow
              icon={Undo2}
              title={words.lastUpdate}
              line={words.lastUpdateFrom(
                lastUpdate.version,
                dayWords(clock, lastUpdate.since),
              )}
            />
          )}
        </ul>
      </Section>
    </div>
  );
}
