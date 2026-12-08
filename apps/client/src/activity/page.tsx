import type {
  ActivityKind,
  AppInfo,
  DeviceInfo,
  Places,
} from "@meetsanctum/app-sdk";
import type { Language } from "@meetsanctum/app-sdk/languages";
import {
  Button,
  SegmentedControl,
  useHomeClock,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Section, SettingsPageBar } from "../components";
import { coreDevices } from "../core-devices";
import { coreJson } from "../core-fetch";
import { settingsTitles } from "../settings-title-words";
import { daysOf, foldCauses, useActivity, type Folded } from "./data";
import {
  ActivityEnd,
  ActivityProblem,
  ActivitySkeleton,
  FoldedRow,
  heatsOnlyIn,
  type ListContext,
} from "./list";
import { logWords } from "./log-words";

// Activity: the home's whole log, a page of Settings with its title in the
// top bar and Done beside it. It shows everything or one kind, devices,
// automations, setup or the system, and one device's when opened from its
// detail, as a token that clears. Days are cards, newest first; what a
// press, a run or an app's action led to folds under it. Settings shows the
// newest few in a section of its own, with Show all.

const kinds = ["all", "devices", "automations", "setup", "system"] as const;

// Room names, for "Moved to Office", device names for the token, and what
// each thermostat can do, which some entries' words follow: null until the
// devices have loaded, or none where they couldn't.
function usePlacesAndDevices() {
  const [places, setPlaces] = useState<Places>();
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  useEffect(() => {
    let isCurrent = true;
    coreJson<Places>("/api/places")
      .then((next) => isCurrent && setPlaces(next))
      .catch(() => undefined);
    coreDevices()
      .then((next) => isCurrent && setDevices(next))
      .catch(() => isCurrent && setDevices([]));
    return () => {
      isCurrent = false;
    };
  }, []);
  return { places, devices };
}

function roomNames(places: Places | undefined) {
  return (id: string) =>
    places?.rooms.find((room) => room.id === id)?.name ?? null;
}

// How far back a list goes, for its end.
function endWords(language: Language, kind: ActivityKind | "all") {
  const end = logWords[language].end;
  return kind === "setup" || kind === "system"
    ? end.year
    : kind === "all"
      ? end.all
      : end.kind;
}

export function ActivityPage(props: {
  device?: string;
  apps: readonly AppInfo[];
  live: LiveFeed;
  onDone: () => void;
  // The page under it in Settings, which Back returns to: without one it
  // was opened from elsewhere, and Done closes it.
  backTo?: string;
}) {
  const [kind, setKind] = useState<ActivityKind | "all">("all");
  const [device, setDevice] = useState(props.device);
  const { places, devices } = usePlacesAndDevices();
  const clock = useHomeClock();
  const { language, words } = useWords(logWords);
  const title = settingsTitles[language].activity;
  const activity = useActivity(
    { device, kind: kind === "all" ? undefined : kind },
    props.live,
  );
  // The same context while nothing in it changes, so rows that have not
  // changed are not rendered again.
  const context = useMemo<ListContext>(
    () => ({
      where: "home",
      apps: props.apps,
      rooms: roomNames(places),
      heatsOnly: heatsOnlyIn(devices ?? []),
    }),
    [props.apps, places, devices],
  );
  // What a press, run or app's action led to folds under it, on its day.
  const days = useMemo(() => {
    const rows = foldCauses(activity.entries);
    const byEntry = new Map<string, Folded>(
      rows.map((row) => [row.entry.id, row]),
    );
    return daysOf(
      language,
      clock,
      rows.map((row) => row.entry),
    ).map((day) => ({
      ...day,
      rows: day.entries.map((entry) => byEntry.get(entry.id)!),
    }));
  }, [activity.entries, clock, language]);
  const deviceName =
    devices?.find((each) => each.id === device)?.name ??
    activity.entries.find((entry) => entry.subject?.id === device)?.subject
      ?.name ??
    words.oneDevice;

  return (
    <div lang={language} className="contents">
      <SettingsPageBar
        title={title}
        titleLang={language}
        backTo={props.backTo}
        onBack={props.onDone}
      />
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <SegmentedControl
          label={words.show}
          options={kinds.map((value) => ({
            value,
            label: words.kinds[value],
          }))}
          value={kind}
          onValueChange={(value) => setKind(value)}
          size="sm"
          phoneMenu
        />
        {device && (
          <span className="flex h-8 items-center gap-1 rounded-md bg-card ps-3 pe-1 text-sm font-medium">
            {deviceName}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={words.showWholeHome}
              onClick={() => setDevice(undefined)}
            >
              <X aria-hidden="true" />
            </Button>
          </span>
        )}
      </div>
      {/* Rows wait for the devices too, so a heat pump's entry doesn't
          change its words once they come. */}
      {activity.state === "loading" || devices === null ? (
        <Section id="activity-loading" title={words.today}>
          <ActivitySkeleton />
        </Section>
      ) : activity.state === "failed" ? (
        <Section id="activity-problem" title={title}>
          <ActivityProblem
            what={words.didntLoad}
            reason={activity.problem}
            onRetry={activity.retry}
          />
        </Section>
      ) : days.length === 0 ? (
        <Section id="activity-empty" title={title}>
          <p className="m-0 text-sm font-medium">{words.nothingYet}</p>
          <p className="m-0 text-[13px] font-medium text-muted-foreground">
            {words.whatShows}
          </p>
        </Section>
      ) : (
        <>
          {days.map((day) => (
            <Section
              key={day.key}
              id={`activity-${day.key}`}
              title={day.heading}
            >
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {day.rows.map((row) => (
                  <li key={row.entry.id}>
                    <FoldedRow row={row} context={context} />
                  </li>
                ))}
              </ul>
            </Section>
          ))}
          <ActivityEnd
            more={activity.more}
            older={activity.older}
            problem={activity.problem}
            end={endWords(language, kind)}
            onOlder={activity.loadOlder}
          />
        </>
      )}
    </div>
  );
}
