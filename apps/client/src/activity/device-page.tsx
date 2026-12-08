import type { DeviceInfo } from "@meetsanctum/app-sdk";
import type { Language } from "@meetsanctum/app-sdk/languages";
import {
  Button,
  useHomeClock,
  useWords,
  type LiveFeed,
  type SwipePage,
} from "@meetsanctum/ui-sdk";
import { List } from "lucide-react";
import { useId } from "react";

import { width } from "../device-history";
import { settingsTitles } from "../settings-title-words";
import { daysOf, useActivity } from "./data";
import { lastChangeWords } from "./device-entries";
import {
  ActivityProblem,
  ActivityRow,
  ActivitySkeleton,
  heatsOnlyIn,
  type ListContext,
} from "./list";
import { logWords } from "./log-words";

// A device's Activity page in its detail, after History: its last change, or
// a remote's last press, then what happened to it lately, by day, straight
// on the glass, and Show all in Activity for the rest. History says what it
// was; this says who did what.

// As many as the detail shows; Activity has the rest.
const shown = 8;

export type DeviceActivityContext = ListContext & {
  live: LiveFeed;
  onShowAll: (device: string) => void;
};

/** The Activity page for a device's detail. */
export function activityPage(
  language: Language,
  device: DeviceInfo,
  context: DeviceActivityContext,
): SwipePage {
  return {
    id: "activity",
    label: settingsTitles[language].activity,
    labelLang: language,
    icon: List,
    content: (
      <DeviceActivity
        key={device.id}
        device={device}
        // A remote's last press; a light with a button changes as a light.
        isRemote={device.type === "button"}
        context={context}
      />
    ),
  };
}

function DeviceActivity(props: {
  device: DeviceInfo;
  isRemote: boolean;
  context: DeviceActivityContext;
}) {
  const { device, isRemote, context } = props;
  const activity = useActivity({ device: device.id }, context.live, {
    limit: shown,
  });
  const headingId = useId();
  const clock = useHomeClock();
  const { language, words } = useWords(logWords);
  const entries = activity.entries.slice(0, shown);
  const last = entries.find((entry) =>
    isRemote
      ? entry.source === "devices" && entry.action === "device.press"
      : entry.outcome === "ok" &&
        (entry.done ||
          (entry.source === "devices" &&
            (entry.action === "device.command" ||
              entry.action === "device.changed"))),
  );

  return (
    <div
      lang={language}
      className={`${width} flex flex-col gap-8 [--history-width:520px]`}
    >
      <section aria-labelledby={headingId} className="flex flex-col gap-1">
        <h3
          id={headingId}
          className="m-0 text-[13px] leading-[18px] font-medium text-(--silver)"
        >
          {isRemote ? words.lastPress : words.lastChange}
        </h3>
        <p className="m-0 text-2xl leading-8 font-light">
          {activity.state === "loading"
            ? " "
            : last
              ? lastChangeWords(language, clock, last)
              : isRemote
                ? words.notPressed
                : words.notChanged}
        </p>
      </section>
      {activity.state === "loading" ? (
        <ActivitySkeleton />
      ) : activity.state === "failed" ? (
        <ActivityProblem
          what={words.itsDidntLoad}
          reason={activity.problem}
          onRetry={activity.retry}
        />
      ) : (
        daysOf(language, clock, entries).map((day) => (
          <section key={day.key} className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] leading-[18px] font-medium text-(--silver)">
              {day.heading}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {day.entries.map((entry) => (
                <li key={entry.id}>
                  <ActivityRow
                    entry={entry}
                    context={{
                      ...context,
                      where: "device",
                      heatsOnly: heatsOnlyIn([device]),
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <Button
        variant="outline"
        className="self-center"
        onClick={() => context.onShowAll(device.id)}
      >
        {words.showAll}
      </Button>
    </div>
  );
}
