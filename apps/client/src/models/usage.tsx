import {
  modelsUsePermission,
  permissionWords,
  type AppInfo,
  type Language,
  type ModelsInfo,
} from "@meetsanctum/app-sdk";
import { dayText } from "@meetsanctum/app-sdk/clock";
import { number } from "@meetsanctum/app-sdk/words";
import { Button, SegmentedControl, useWords } from "@meetsanctum/ui-sdk";
import { LineChart, type DaysLineChartProps } from "@meetsanctum/ui-sdk/charts";
import { useId, useState } from "react";

import { AppIcon } from "../app-icon";
import { Row, Section } from "../components";
import type { ModelsResponse } from "./data";
import { sourceName } from "./sentences";
import { modelsWords } from "./words";

// Settings → AI models' Tokens used: the last 30 days as a line for each
// source's model, earlier models apart from the one it has now, or for each
// app, as Show chooses, with each one's total under it, and
// the apps that may use the home's AI model. Hover, a tap or the arrow keys
// read a day's tokens. A home that hasn't used any says so instead.

type Shown = "models" | "apps";

type Series = { key: string; name: string; values: number[]; model?: string };
type ChartSeries = [] | [Series] | [Series, Series] | [Series, Series, Series];

// Each keeps the colour of its place in the home's list, the theme's
// --series-1 to --series-3, whichever is shown or in use. More than three
// fold into one.
function withOthers(series: Series[], others: string): ChartSeries {
  const [first, second, third, ...rest] = series;
  if (!first) return [];
  if (!second) return [first];
  if (!third) return [first, second];
  if (rest.length === 0) return [first, second, third];
  return [
    first,
    second,
    {
      key: "others",
      name: others,
      values: third.values.map((value, day) =>
        rest.reduce((sum, each) => sum + each.values[day]!, value),
      ),
    },
  ];
}

const sum = (tokens: readonly (number | null)[]) =>
  tokens.reduce<number>((total, each) => total + (each ?? 0), 0);

// The top of the scale: 1, 2 or 5 times a power of ten, at least the most.
function niceTop(most: number) {
  if (most <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 5, 10].map((step) => step * power).find((top) => top >= most)!;
}

function scaleText(language: Language, value: number) {
  if (value >= 1000) {
    const digits = value % 1000 === 0 ? 0 : 1;
    return `${number(language, value / 1000, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false,
    })}k`;
  }
  return number(language, value);
}

// A day of the home's, 2026-11-03, as the chart takes it: its midnight in
// UTC, which says it whatever the device's own time zone.
const startOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

function Chart(props: {
  series: DaysLineChartProps["series"];
  days: string[];
  label: string;
}) {
  const { language, words } = useWords(modelsWords);
  const { series } = props;
  const top = niceTop(
    Math.max(
      ...series.flatMap((each) => each.values.map((value) => value ?? 0)),
    ),
  );
  return (
    <LineChart
      mode="days"
      days={props.days.map(startOf)}
      series={series}
      format={{
        gutter: 40,
        shown: (value: number) => value,
        text: (value: number) => number(language, value),
        grid: (value) => scaleText(language, value),
      }}
      scale={{ min: 0, max: top, lines: [0, top / 2, top] }}
      name={words.tokensChart}
      label={props.label}
      height={128}
      date={(start: number) => dayText(start, "UTC", language)}
      tone="page"
    />
  );
}

export function TokensUsed(props: {
  info: ModelsResponse;
  installed: readonly AppInfo[];
}) {
  const { language, words } = useWords(modelsWords);
  const count = (value: number) => number(language, value);
  const { info } = props;
  const { usage } = info;
  const [shown, setShown] = useState<Shown>("models");
  const showId = useId();
  const sources = new Map(info.sources.map((each) => [each.id, each]));
  const appNames = new Map(
    [...info.apps, ...props.installed].map((app) => [app.id, app.name]),
  );
  const dailyModels: (ModelsInfo["usage"]["sources"][number] & {
    model?: string;
    modelName?: string;
  })[] = usage?.models ?? usage?.sources ?? [];
  const bySource = withOthers(
    dailyModels.map((each) => {
      const source = sources.get(each.id);
      return {
        key: each.model === undefined ? each.id : `${each.id} ${each.model}`,
        model: each.model,
        name: source
          ? sourceName(language, {
              ...source,
              modelName:
                each.model === undefined
                  ? source.modelName
                  : each.modelName || each.model || words.earlierModel,
            })
          : words.aSource,
        values: each.tokens,
      };
    }),
    words.otherModelsLine,
  );
  const labels = bySource.map(({ name, model }) => ({ name, model }));
  for (const each of bySource) {
    if (
      each.model &&
      labels.some(
        (other) => other.name === each.name && other.model !== each.model,
      )
    ) {
      each.name = `${each.name} (${each.model})`;
    }
  }
  const byApp = withOthers(
    [
      ...(usage?.apps ?? []).map((each) => ({
        key: each.id,
        name: appNames.get(each.id) ?? each.id,
        values: each.tokens,
      })),
      ...(usage && sum(usage.checks) > 0
        ? [
            {
              key: "checks",
              name: words.checksInSettings,
              values: usage.checks,
            },
          ]
        : []),
    ],
    words.otherApps,
  );
  const total = sum(bySource.flatMap((each) => each.values));
  const series = shown === "models" ? bySource : byApp;

  return (
    <Section
      id="settings-models-tokens"
      title={words.tokensUsed}
      hint={total > 0 ? words.tokensInMonth(total) : undefined}
      action={
        total > 0 && (
          <div className="flex items-center gap-2">
            <span
              id={showId}
              className="text-[13px] font-medium text-muted-foreground"
            >
              {words.show}
            </span>
            <SegmentedControl
              labelledBy={showId}
              options={[
                { value: "models", label: words.shown.models },
                { value: "apps", label: words.shown.apps },
              ]}
              value={shown}
              onValueChange={(value) => setShown(value)}
              size="sm"
            />
          </div>
        )
      }
    >
      {!usage ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {info.sources.map((source) => (
            <li key={source.id}>
              <Row
                title={sourceName(language, source)}
                detail={words.todayAndMonth(
                  source.tokens.today,
                  source.tokens.month,
                )}
              />
            </li>
          ))}
        </ul>
      ) : total === 0 ? (
        <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {words.noTokens}
        </p>
      ) : (
        <>
          <Chart
            key={shown}
            series={series}
            days={usage.days}
            label={words.chartLabel[shown]}
          />
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {series.map((each, at) => (
              <li key={each.key} className="flex items-center gap-2.5 text-sm">
                <span
                  aria-hidden="true"
                  className="h-[3px] w-3.5 shrink-0 rounded-xs"
                  style={{ background: `var(--series-${at + 1})` }}
                />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {each.name}
                </span>
                <span className="font-medium tabular-nums">
                  {count(sum(each.values))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
        {words.providerCharges}
      </p>
    </Section>
  );
}

const permissionTitle = (language: Language) =>
  permissionWords(language, modelsUsePermission).title;

export function AppsUsing(props: {
  apps: ModelsInfo["apps"];
  installed: readonly AppInfo[];
  onOpenApp?: (appId: string) => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { apps } = props;
  return (
    <Section id="settings-models-apps" title={words.appsThatUseIt}>
      {apps.length === 0 ? (
        <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {words.noAppUses}
        </p>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {apps.map((app) => {
              const installed = props.installed.find(
                (each) => each.id === app.id,
              );
              return (
                <li key={app.id} className="flex items-center gap-3">
                  {installed?.icon && (
                    <AppIcon
                      appId={installed.id}
                      icon={installed.icon}
                      className="size-8"
                    />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
                    <span className="truncate text-sm font-medium">
                      {installed?.name ?? app.name}
                    </span>
                    <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                      {app.tokens.month > 0
                        ? words.usesModel
                        : words.hasntAsked}
                    </span>
                  </span>
                  {props.onOpenApp &&
                    installed &&
                    installed.pages.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => props.onOpenApp?.(app.id)}
                      >
                        {words.open}
                      </Button>
                    )}
                </li>
              );
            })}
          </ul>
          <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {words.withPermission(permissionTitle(language))}
          </p>
        </>
      )}
    </Section>
  );
}
