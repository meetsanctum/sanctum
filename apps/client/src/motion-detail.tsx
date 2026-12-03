import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { useWords } from "@meetsanctum/ui-sdk";

import { DayAndWeek } from "./day-and-week";
import { motionText } from "./motion";
import {
  motionSentence,
  motionSpanText,
  motionWeekHeadline,
} from "./motion-history-data";
import { motionWords } from "./motion-words";

// A motion sensor's Motion page, the first of its detail: its day and its
// week (day-and-week.tsx), with motion as the White spans and quiet as the
// hairline, in a motion sensor's words.

type Motion = Extract<CapabilityInfo, { kind: "motion" }>;

/** What it says now, as its tile does, in the clock's language. */
function nowText(
  clock: HomeClock,
  device: DeviceInfo,
  capability: Motion,
  now: number,
) {
  const words = motionWords[clock.language];
  if (device.availability === "offline") return words.offline;
  if (!capability.state) return words.waiting;
  return motionText(clock, capability.state.motion, capability.changedAt, now);
}

export function MotionPage(props: { device: DeviceInfo; capability: Motion }) {
  const { device, capability } = props;
  const { language, words } = useWords(motionWords);
  return (
    <DayAndWeek
      device={device}
      capability={capability}
      words={{
        field: "motion",
        now: (clock, now) => nowText(clock, device, capability, now),
        sentence: motionSentence,
        band: words.band,
        span: (span) => motionSpanText(language, span),
        week: motionWeekHeadline,
        columns: {
          label: words.eachDay,
          none: words.noMotion,
          spoken: words.ofMotion,
        },
      }}
    />
  );
}
