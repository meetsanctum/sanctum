import type { AppContext, HistoryStatistic } from "@meetsanctum/app-sdk";
import { z } from "zod";
import type { Binding, Setup, Sensor } from "./model.js";
import { weatherHistory } from "./weather.js";

const values = z.array(z.number().nullable());
export const historyResult = z.object({
  times: z.array(z.number()),
  flow: values,
  back: values,
  outside: values,
  disabled: z.array(z.enum(["flow", "back", "outside"])),
});
export type TemperatureHistory = z.infer<typeof historyResult>;

const hour = 3600000;
const step = hour / 12;

// A missing interval contributes neither time nor temperature to the mean.
export function averages(
  times: number[],
  readings: Pick<HistoryStatistic, "start" | "mean" | "seconds">[],
  end: number,
) {
  let next = 0;
  return times.map((start, i) => {
    const until = times[i + 1] ?? end;
    let total = 0,
      seconds = 0;
    while (next < readings.length) {
      const reading = readings[next]!;
      const at = Date.parse(reading.start);
      if (at >= until) break;
      next++;
      if (at < start) continue;
      total += reading.mean * reading.seconds;
      seconds += reading.seconds;
    }
    return seconds ? total / seconds : null;
  });
}

export async function temperatureHistory(
  ctx: AppContext,
  settings: Setup,
  access: {
    canReadSensors: boolean;
    canReadHistory: boolean;
    sensors: Sensor[];
    weather: { source: string } | null;
  },
  week: boolean,
): Promise<TemperatureHistory> {
  const clock = await ctx.clock();
  const now = Date.now();
  const end = week ? now : Math.floor(now / step) * step;
  const times = week
    ? Array.from({ length: 7 }, (_, i) => clock.startOfDay(now, 6 - i))
    : Array.from({ length: 288 }, (_, i) => end - (288 - i) * step);
  const start = times[0]!;
  const disabled: TemperatureHistory["disabled"] = [];
  async function read(part: Binding | null, key: "flow" | "back" | "outside") {
    if (
      !settings.distribution ||
      !part ||
      !access.canReadHistory ||
      !access.canReadSensors ||
      !access.sensors.some(
        (s) => s.device === part.device && s.capability === part.capability,
      )
    )
      return [];
    const query = (from: number, to: number, period: "hour" | "5m") =>
      ctx.history.statistics({
        device: part.device,
        capability: part.capability,
        period,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
      });
    const stats = await query(start, end, week ? "hour" : "5m");
    if (!stats.kept) {
      disabled.push(key);
      return [];
    }
    let readings = stats.fields.value ?? [];
    if (week) {
      // UTC hours crossing local midnight need their five-minute parts.
      const boundaries = new Set(
        times
          .filter((at) => at % hour !== 0)
          .map((at) => Math.floor(at / hour) * hour),
      );
      readings = readings.filter((r) => !boundaries.has(Date.parse(r.start)));
      for (const at of boundaries) {
        const finer = await query(at, Math.min(at + hour, end), "5m");
        readings.push(...(finer.fields.value ?? []));
      }
      readings.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    }
    return averages(times, readings, end);
  }
  async function outside() {
    if (typeof settings.outside !== "string")
      return read(settings.outside, "outside");
    if (
      !settings.distribution ||
      settings.outside !== "weather" ||
      !access.weather
    )
      return [];
    const samples = await weatherHistory(
      ctx,
      access.weather.source,
      start - (week ? 0 : hour),
    );
    if (week)
      return averages(
        times,
        samples.map(({ at, value }) => ({
          start: at,
          mean: value,
          seconds: 3600,
        })),
        end,
      );
    // Weather reports hourly. Never extend an observation across a missed hour.
    let next = 0;
    return times.map((at) => {
      while (next < samples.length && Date.parse(samples[next]!.at) <= at)
        next++;
      const known = samples[next - 1];
      return known && at - Date.parse(known.at) < hour ? known.value : null;
    });
  }
  const flow = await read(settings.flow, "flow");
  const back = await read(settings.back, "back");
  return { times, flow, back, outside: await outside(), disabled };
}
