import type {
  CapabilityInfo,
  DeviceInfo,
  Language,
} from "@meetsanctum/app-sdk";
import { useHomeClock, useWords, type SwipePage } from "@meetsanctum/ui-sdk";
import { DayBandChart, WeekColumnsChart } from "@meetsanctum/ui-sdk/charts";
import { History } from "lucide-react";

import {
  columnsOf,
  Notice,
  Part,
  useDayAndWeek,
  width,
  type ColumnWords,
} from "./device-history";
import {
  bandSpan,
  dayMs,
  daysOf,
  joinedSpans,
  spansOf,
} from "./device-history-data";
import { historyWords } from "./device-history-words";
import {
  mediaSentence,
  mediaSpanText,
  playedHeadline,
  playedWeekHeadline,
} from "./media-history-data";
import { mediaWords } from "./media-words";

// A media player's History page in its detail, after its Playing and its
// Remote or Volume, from core History: the last 24 hours as a band, its
// playing as White spans, the time a player with power was on without
// playing as a faint fill and the rest as a hairline; and the last 7 days
// as a column a day of how long it played. As a light's History, it reads
// the history when it opens and every 5 minutes, and carries what the
// player is now to the end of the band meanwhile.

type Media = Extract<CapabilityInfo, { kind: "media" }>;

/** A media player's History page, its tab named in a language. */
export function mediaHistoryPage(
  language: Language,
  device: DeviceInfo,
  capability: Media,
): SwipePage {
  return {
    id: "history",
    label: historyWords[language].history,
    labelLang: language,
    icon: History,
    content: (
      <MediaHistoryPage
        key={`${device.id}/${capability.id}`}
        device={device}
        capability={capability}
      />
    ),
  };
}

function MediaHistoryPage(props: { device: DeviceInfo; capability: Media }) {
  const { device, capability } = props;
  const { loaded, failed, now, live } = useDayAndWeek(device, capability);
  const clock = useHomeClock();
  const { language, words } = useWords(mediaWords);
  const history = historyWords[language];
  const playedWords: ColumnWords = {
    label: words.eachDay,
    none: words.nothingPlayed,
    spoken: words.playedFor,
  };

  if (loaded && !loaded.states.kept) {
    return <Notice lang={language}>{history.notKept}</Notice>;
  }
  if (failed && !loaded) {
    return <Notice lang={language}>{history.cantRead}</Notice>;
  }

  const from = now - dayMs;
  const spans = loaded ? spansOf(loaded.states, from, now, live) : [];
  const days = loaded
    ? daysOf(clock, loaded.statistics, spans, now, "playing")
    : [];

  return (
    <div
      lang={language}
      data-loading={loaded ? undefined : ""}
      className={`${width} flex flex-col gap-10 transition-opacity [--history-width:480px] data-loading:opacity-0`}
    >
      <Part
        title={history.lastDay}
        headline={playedHeadline(clock, spans, from, now)}
        sentence={mediaSentence(
          clock,
          spans,
          days,
          from,
          now,
          capability.features.power,
        )}
      >
        <DayBandChart
          spans={joinedSpans(spans)
            .filter((span) => span.to > span.from)
            .map(bandSpan)}
          from={from}
          to={now}
          label={words.band}
          text={(span) => mediaSpanText(language, span)}
        />
      </Part>
      <Part
        title={history.lastWeek}
        headline={playedWeekHeadline(clock, days, now)}
      >
        <WeekColumnsChart
          now={now}
          {...columnsOf(language, days, playedWords)}
        />
      </Part>
    </div>
  );
}
