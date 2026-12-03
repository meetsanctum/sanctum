import type { Forecast, TemperatureUnit } from "@meetsanctum/app-sdk";
import { useHomeClock, useWords, widgetIconOf } from "@meetsanctum/ui-sdk";

import { condition } from "../conditions";
import { dateIn, daysFromToday } from "../days";
import { weatherNow } from "../hours";
import { daySummary, summarySentence } from "../summary";
import { weatherWords } from "../words";
import { degrees, timeAt } from "./format";
import { Heading } from "./parts";

// The weather now, on the page itself with no card: the temperature as a
// large numeral, the sky in words, what it feels like with today's high and
// low, and the rest of the day in one sentence.

export function NowBlock(props: {
  forecast: Forecast;
  unit: TemperatureUnit;
  now: Date;
}) {
  const { forecast, unit, now } = props;
  const clock = useHomeClock();
  const { language, words } = useWords(weatherWords);
  const current = weatherNow(forecast, now);
  const today = daysFromToday(clock, forecast, now).find(
    (day) => day.date === dateIn(clock, forecast.timeZone, now),
  );
  const { sky, icon } = condition(current.weatherCode, current.isDay ?? true);
  const Icon = widgetIconOf[icon];
  const summary = daySummary(clock, forecast, now);
  return (
    <section aria-labelledby="weather-now" className="flex min-w-0 flex-col">
      <Heading id="weather-now">{words.now}</Heading>
      <p className="m-0 mt-2.5 text-[132px] leading-[120px] font-light tracking-[-0.035em] whitespace-nowrap max-sm:mt-1.5 max-sm:text-[112px] max-sm:leading-[104px]">
        {degrees(language, current.temperatureC, unit)}
      </p>
      <p className="m-0 mt-3 flex items-center gap-2.5 text-2xl leading-8 whitespace-nowrap max-sm:mt-2.5">
        <Icon
          aria-hidden="true"
          className="size-7 shrink-0"
          strokeWidth={1.5}
        />
        {words.conditions[sky]}
      </p>
      <p className="m-0 mt-1.5 text-[15px] leading-[22px] text-muted-foreground">
        {words.feelsHighLow(
          degrees(language, current.apparentTemperatureC, unit),
          degrees(language, today?.temperatureMaxC ?? null, unit),
          degrees(language, today?.temperatureMinC ?? null, unit),
        )}
      </p>
      {summary && (
        <p className="m-0 mt-4 text-[15px] leading-[22px] text-balance max-sm:mt-3">
          {summarySentence(language, summary, (instant) =>
            timeAt(clock, instant, forecast.timeZone),
          )}
        </p>
      )}
    </section>
  );
}
