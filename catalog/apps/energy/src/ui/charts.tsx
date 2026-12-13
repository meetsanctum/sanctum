import {
  convertTemperature,
  formatTemperature,
  number,
  SegmentedControl,
  useAppClient,
  useHomeClock,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  ComparisonChart,
  WeekColumnsChart,
  type ComparisonPanel,
  type ComparisonLine,
} from "@meetsanctum/ui-sdk/charts";
import { memo, type ReactNode, useEffect, useMemo, useState } from "react";
import { energyWords } from "../words";
import type { Snapshot } from "../model";
import type { TemperatureHistory } from "../history";
import { after, type oil } from "../oil";
import { note } from "./fields";

export function TemperatureChart({
  data,
  children,
  refresh,
}: {
  refresh?: number;
  data: Snapshot;
  children: ReactNode;
}) {
  const { words: w } = useWords(energyWords);
  const [period, set] = useState("day");
  const s = data.settings;
  const sensors = !!(s.flow || s.back || typeof s.outside === "object");
  const off = sensors && (!data.canReadHistory || !data.canReadSensors);
  const weather = s.outside === "weather" && data.canReadWeather;
  const chart = (sensors && !off) || weather;
  return (
    <div className="px-2.5 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {children}
        {chart && (
          <SegmentedControl
            size="sm"
            label={w.period}
            options={[
              { value: "day", label: w.day },
              { value: "week", label: w.seven },
            ]}
            value={period}
            onValueChange={set}
          />
        )}
      </div>
      {off && <p className={note}>{w.historyOff}</p>}
      {chart && (
        <div className="mt-3">
          {period === "week" && (
            <p className="mb-2 text-[13px] text-muted-foreground">
              {w.dailyMeans}
            </p>
          )}
          <History
            key={[data.revision, period, off, weather, refresh].join("-")}
            period={period}
          />
        </div>
      )}
    </div>
  );
}

const History = memo(function History({ period }: { period: string }) {
  const client = useAppClient();
  const { words: w, language } = useWords(energyWords);
  const unit = useTemperatureUnit();
  const clock = useHomeClock();
  const [history, set] = useState<TemperatureHistory | null>();
  const week = period === "week";
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = (await client.call("energy.history", {
          period,
        })) as TemperatureHistory;
        if (active) set(result);
      } catch {
        if (active) set(null);
      } finally {
        if (active) timer = setTimeout(load, 300000 - (Date.now() % 300000));
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, period]);
  const panels = useMemo(() => {
    if (!history || !unit) return [];
    const format = {
      gutter: 42,
      shown: (v: number) => convertTemperature(v, "celsius", unit),
      text: (v: number) => formatTemperature(v, unit, { language }),
      grid: (v: number) => number(language, v) + "°",
    };
    const panels: ComparisonPanel[] = [];
    const pipes: ComparisonLine[] = [];
    const known = (values: (number | null)[]) => values.some((v) => v != null);
    if (known(history.flow))
      pipes.push({
        name: w.flow,
        shape: "circle",
        colour: "var(--series-1)",
        values: history.flow,
      });
    if (known(history.back))
      pipes.push({
        name: w.back,
        shape: "square",
        colour: "var(--series-2)",
        values: history.back,
      });
    if (pipes.length) panels.push({ height: 156, series: pipes, format });
    if (known(history.outside))
      panels.push({
        height: 90,
        format,
        series: [
          {
            name: w.outside,
            shape: "diamond",
            colour: "var(--sky-text)",
            values: history.outside,
          },
        ],
      });
    return panels;
  }, [history, unit, w, language]);
  if (history === undefined)
    return (
      <p role="status" className={note}>
        {w.loading}
      </p>
    );
  if (history === null)
    return (
      <p role="status" className={note}>
        {w.historyFailed}
      </p>
    );
  return (
    <>
      {history.disabled.length > 0 && (
        <p className={note}>
          {history.disabled.map((id) => w[id]).join(", ")} · {w.historyOff}
        </p>
      )}
      {panels.length ? (
        <ComparisonChart
          label={w.temperatureHistory}
          panels={panels}
          times={history.times}
          tick={week ? clock.weekdayText : clock.timeText}
          about={week ? clock.dayText : clock.timeText}
          unknown="–"
        />
      ) : (
        !history.disabled.length && <p className={note}>{w.noHistory}</p>
      )}
    </>
  );
});

export function DailyUse({
  today,
  usage,
}: {
  today: string;
  usage: ReturnType<typeof oil>["usage"];
}) {
  const clock = useHomeClock();
  const { language, words: w } = useWords(energyWords);
  const days = Array.from({ length: 7 }, (_, i) => {
    const end = after(today, i - 6);
    const rows = usage.filter(
      (u) => u.end === end && (u.start === after(end, -1) || u.start === end),
    );
    return {
      start: clock.at(end, 0, 0).getTime(),
      value: rows.some((u) => u.start === after(end, -1))
        ? rows.reduce((sum, u) => sum + u.used, 0)
        : null,
    };
  });
  if (!days.some((d) => d.value !== null)) return null;
  const text = (d: (typeof days)[number]) =>
    d.value === null
      ? w.unknown
      : number(language, d.value, { maximumFractionDigits: 1 }) + " L";
  return (
    <div className="px-2.5 py-2">
      <WeekColumnsChart
        days={days}
        now={clock.at(today, 12, 0).getTime()}
        label={w.used}
        scale="amounts"
        tone="page"
        text={text}
        spoken={text}
        none="0 L"
        topText={(v) => number(language, v) + " L"}
      />
    </div>
  );
}
