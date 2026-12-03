import {
  maintenanceOf,
  type CapabilityInfo,
  type DeviceInfo,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { useWords } from "@meetsanctum/ui-sdk";

import { contactNowText } from "./contact";
import {
  contactSentence,
  contactSpanText,
  contactWeekHeadline,
  doorWeekHeadline,
  openedTimes,
} from "./contact-history-data";
import { contactWords } from "./contact-words";
import { DayAndWeek } from "./day-and-week";

// A contact sensor's Contact page, the first of its detail: its day and its
// week (day-and-week.tsx), with open as the White spans and closed as the
// hairline, in a contact sensor's words. The week is how long it was open
// each day; for a sensor shown as a door, how often it was opened, since a
// door is opened to go through and how long says little.

type Contact = Extract<CapabilityInfo, { kind: "contact" }>;

/**
 * What it says now, in the clock's language: as its tile does while nothing
 * is known of it, and otherwise whether it is open, with since when it has
 * been closed.
 */
export function contactNow(
  clock: HomeClock,
  device: DeviceInfo,
  capability: Contact,
  now: number,
) {
  const words = contactWords[clock.language];
  if (device.availability === "offline") {
    return device.leftAt === null ? words.offline : words.notPaired;
  }
  if (maintenanceOf(device, now) === "quiet") return words.notHeardFrom;
  if (!capability.state) return words.waiting;
  return contactNowText(
    clock,
    capability.state.open,
    capability.changedAt,
    now,
  );
}

export function ContactPage(props: {
  device: DeviceInfo;
  capability: Contact;
}) {
  const { device, capability } = props;
  const { language, words } = useWords(contactWords);
  const isDoor = device.shownAs === "door";
  return (
    <DayAndWeek
      device={device}
      capability={capability}
      words={{
        field: "open",
        now: (clock, now) => contactNow(clock, device, capability, now),
        sentence: contactSentence,
        band: words.band,
        span: (span) => contactSpanText(language, span),
        week: isDoor ? doorWeekHeadline : contactWeekHeadline,
        counted: isDoor,
        columns: {
          label: isDoor ? words.openedEachDay : words.openEachDay,
          none: isDoor ? words.notOpened : words.notOpen,
          spoken: words.openFor,
          ...(isDoor && {
            counts: {
              value: (count: number) => openedTimes(language, count),
              spoken: words.openedTimesSpoken,
            },
          }),
        },
      }}
    />
  );
}
