import { Level } from "./level";
import {
  Button,
  icons,
  useHomeClock,
  PageSection,
  SegmentedControl,
  formatTemperature,
  date,
  number,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useState, type ReactNode } from "react";
import type { Snapshot, Binding } from "../model";
import { oil, consumption, litres } from "../oil";
import { energyWords } from "../words";
import { key } from "./settings";
import { note } from "./fields";
import { TemperatureChart, DailyUse } from "./charts";
import { Tank } from "./tank";

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 px-2.5 py-2 text-[15px]">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
export function measured(data: Snapshot, binding: Binding | null, now: number) {
  const sensor =
    binding && data.sensors.find((item) => key(item) === key(binding));
  const interval = binding?.intervalMinutes;
  if (!sensor) return null;
  const stale =
    !sensor.available ||
    (!!interval &&
      (!sensor.at || now - Date.parse(sensor.at) >= interval * 180000));
  return { ...sensor, stale };
}
function Temperatures({
  data,
  edit,
  refresh,
}: {
  refresh?: number;
  data: Snapshot;
  edit: () => void;
}) {
  const { words: w, language } = useWords(energyWords);
  const unit = useTemperatureUnit();
  const clock = useHomeClock();
  const s = data.settings,
    now = Date.now();
  const flow = measured(data, s.flow, now),
    back = measured(data, s.back, now);
  const outside =
    s.outside === "weather"
      ? data.weather && {
          ...data.weather,
          name: w.weather,
          stale: now - Date.parse(data.weather.at) >= 7200000,
        }
      : s.outside !== "none"
        ? measured(data, s.outside, now)
        : null;
  const diff =
    flow?.value != null && back?.value != null && !flow.stale && !back.stale
      ? flow.value - back.value
      : null;
  const temp = (v: number | null) =>
    unit && v !== null ? formatTemperature(v, unit, { language }) : "–";
  return (
    <PageSection
      id="heat"
      title={s.distribution ? w[s.distribution] : w.sensors}
      hint={
        s.distributionName === w.distribution ? undefined : s.distributionName
      }
      action={
        <Button variant="outline" size="sm" onClick={edit}>
          <icons.Pencil aria-hidden />
          {w.edit}
        </Button>
      }
    >
      <TemperatureChart refresh={refresh} data={data}>
        <div className="grid min-w-0 flex-1 basis-80 grid-cols-3 gap-1 py-1">
          {[
            [w.flow, temp(flow?.stale ? null : (flow?.value ?? null))],
            [w.back, temp(back?.stale ? null : (back?.value ?? null))],
            [
              w.difference,
              diff === null || !unit
                ? "–"
                : number(language, diff * (unit === "fahrenheit" ? 1.8 : 1), {
                    maximumFractionDigits: 1,
                  }) + "°",
            ],
          ].map(([label, value]) => (
            <div className="min-w-0" key={label}>
              <div className="text-sm text-muted-foreground">{label}</div>
              <div className="text-xl tabular-nums sm:text-3xl">{value}</div>
            </div>
          ))}
        </div>
      </TemperatureChart>
      {(
        [
          ["flow", flow],
          ["back", back],
          ["outside", outside],
        ] as const
      ).map(([id, item]) =>
        id === "outside" && s.outside === "none" ? null : (
          <Detail
            key={id}
            label={w[id]}
            value={
              item ? (
                <>
                  {item.name} · {temp(item.value)}
                  {item.at && (
                    <span className="block text-end text-[13px] text-muted-foreground">
                      {date(language, Date.parse(item.at), {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: clock.timeZone,
                      })}
                    </span>
                  )}
                  {item.stale ? " · " + w.stale : ""}
                </>
              ) : (
                w.noData
              )
            }
          />
        ),
      )}
    </PageSection>
  );
}

export function Overview({
  data,
  open,
  editSensors,
  refresh,
}: {
  refresh?: number;
  editSensors?: () => void;
  data: Snapshot;
  open: (page: "settings" | "reading" | "delivery") => void;
}) {
  const { words: w, language } = useWords(energyWords);
  const s = data.settings;
  const [period, set] = useState("7");
  const info = oil(s, data.entries, data.today);
  const amount = info.amount;
  const money = (v: number | null) =>
    v === null
      ? "–"
      : number(language, v, { style: "currency", currency: s.currency });
  const on = (day: string) =>
    date(language, Date.parse(day), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const usage = consumption(info.usage, Number(period), data.today);
  return (
    <>
      {!s.distribution && !s.storage && (
        <PageSection title={w.setup} id="welcome">
          <p className={note}>{w.intro}</p>
          <div className="p-2">
            <Button onClick={() => open("settings")}>{w.setup}</Button>
          </div>
        </PageSection>
      )}
      {s.distribution && (
        <Temperatures
          refresh={refresh}
          data={data}
          edit={editSensors ?? (() => open("settings"))}
        />
      )}
      {s.storage === "battery" && (
        <PageSection id="battery" title={w.storage} hint={w.battery}>
          <Detail
            label={s.batteryName}
            value={
              s.charge === null
                ? w.noData
                : number(language, (s.batteryCapacity * s.charge) / 100, {
                    maximumFractionDigits: 2,
                  }) +
                  " kWh · " +
                  number(language, s.charge) +
                  "%"
            }
          />
        </PageSection>
      )}
      {s.storage === "tank" && (
        <>
          <div className="grid min-w-0 gap-6 md:grid-cols-2 md:gap-4">
            <PageSection
              id="tank"
              title={s.tankName}
              hint={s.tankName === w.tank ? undefined : w.tank}
              action={
                <Button
                  variant="link"
                  size="label"
                  onClick={() => open("reading")}
                >
                  {w.reading}
                </Button>
              }
            >
              {amount === null ? (
                <p className={note}>{w.noData}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-4 px-2.5 py-3">
                    <Tank
                      amount={amount}
                      capacity={s.capacity}
                      reserve={s.reserve}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-3xl tabular-nums">
                        {number(language, amount)}{" "}
                        <span className="text-xl">L</span>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {w.capacity} · {number(language, s.capacity)}
                      </div>
                      <div className="mt-4 text-base">
                        {info.due
                          ? w.now
                          : info.order
                            ? w.order + " " + on(info.order)
                            : info.stale
                              ? w.stale
                              : w.noData}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {info.reserveReached
                          ? w.reached
                          : info.reserveDate
                            ? w.atReserve + " " + on(info.reserveDate)
                            : ""}
                      </div>
                    </div>
                  </div>
                  {info.lastReading && (
                    <Detail label={w.reading} value={on(info.lastReading)} />
                  )}
                  {info.needsReading && <p className={note}>{w.fresh}</p>}
                  {!info.stale && !info.daily && !info.reserveReached && (
                    <p className={note}>{w.more}</p>
                  )}
                  {info.daily !== null && (
                    <Detail
                      label={w.daily}
                      value={number(language, info.daily, {
                        maximumFractionDigits: 1,
                      })}
                    />
                  )}
                  <Detail
                    label={w.reserve}
                    value={number(language, s.reserve)}
                  />
                </>
              )}
            </PageSection>
            <PageSection
              id="usage"
              title={w.use}
              action={
                <SegmentedControl
                  size="sm"
                  label={w.period}
                  options={[
                    { value: "7", label: w.seven },
                    { value: "30", label: w.thirty },
                  ]}
                  value={period}
                  onValueChange={set}
                />
              }
            >
              {usage ? (
                <>
                  <Detail
                    label={w.period}
                    value={on(usage.start) + " – " + on(usage.end)}
                  />
                  <Detail
                    label={w.used}
                    value={number(language, usage.used) + " L"}
                  />
                  <Detail label={w.cost} value={money(usage.cost)} />
                </>
              ) : (
                <p className={note}>{w.noUsage}</p>
              )}
              {period === "7" && (
                <DailyUse usage={info.usage} today={data.today} />
              )}
              <Detail label={w.perL} value={money(info.rate)} />
              <Detail
                label={w.value}
                value={money(
                  amount !== null && info.rate !== null
                    ? amount * info.rate
                    : null,
                )}
              />
              <Detail label={w.paid} value={money(info.paid)} />
            </PageSection>
          </div>
          <Level data={data} info={info} on={on} />
          {!!data.entries.length && (
            <PageSection id="history" title={w.history}>
              {data.entries
                .slice()
                .reverse()
                .map((item, i) => (
                  <Detail
                    key={i}
                    label={
                      (item.kind === "reading" ? w.reading : w.deliveries) +
                      " · " +
                      on(item.date)
                    }
                    value={
                      item.kind === "reading"
                        ? number(language, litres(item.level, s.capacity)) +
                          " L"
                        : number(language, item.litres) +
                          " L · " +
                          money(item.invoiceCents / 100)
                    }
                  />
                ))}
            </PageSection>
          )}
        </>
      )}
    </>
  );
}
