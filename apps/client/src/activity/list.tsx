import type {
  ActivityInfo,
  AppIcon as AppIconInfo,
  AppInfo,
  DeviceInfo,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Problem,
  useHomeClock,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  ArchiveRestore,
  BatteryFull,
  BatteryWarning,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Hand,
  Plus,
  Power,
  RefreshCw,
  TabletSmartphone,
  Unlink,
  Wifi,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { memo, useId, useState } from "react";

import { AppIcon } from "../app-icon";
import { problemReason } from "../device-parts";
import { Avatar } from "../components";
import { Skeleton } from "../components/ui/skeleton";
import { shellWords } from "../shell-words";
import { automationsApp } from "../system-apps";
import { hasModeControl, isThermostat } from "../thermostat";
import type { ActivityState, Folded } from "./data";
import type { HeatsOnly } from "./device-entries";
import { activityWords, type RoomNames, type Where } from "./entries";
import { logWords } from "./log-words";

// The rows of an activity list: who or what did it by its mark, a person by
// their avatar, an app by its icon; what happened and who, a problem with an
// icon and red words; and the time. On a device's glass the rows sit
// straight on it, on an app's page in a filled card a day.

const zigbee: AppIconInfo = { glyph: "radio-tower", color: "graphite" };

// The icon an entry shows when no person or app did it.
function iconOf(entry: ActivityInfo): LucideIcon {
  switch (entry.action) {
    case "device.changed":
      return Hand;
    case "device.press":
      return CircleDot;
    case "device.offline":
      return WifiOff;
    case "device.online":
      return Wifi;
    case "device.left":
      return Unlink;
    case "device.finished":
      return CircleCheck;
    case "device.quiet":
    case "device.battery.low":
      return BatteryWarning;
    case "device.battery.new":
      return BatteryFull;
    case "device.register":
      return Plus;
    case "sanctum.start":
      return Power;
    case "restore":
    case "restore.dismiss":
      return ArchiveRestore;
  }
  if (entry.action.startsWith("update.")) return RefreshCw;
  if (entry.who.kind === "client") return TabletSmartphone;
  if (entry.who.kind === "device") return Hand;
  return Circle;
}

function Mark(props: { entry: ActivityInfo; apps: readonly AppInfo[] }) {
  const { entry } = props;
  const { who } = entry;
  if (who.kind === "person" && who.name) {
    return <Avatar name={who.name} colour={who.colour ?? "var(--pewter)"} />;
  }
  const appId =
    entry.app?.id ??
    entry.run?.app ??
    (who.kind === "app" ? who.id : null) ??
    (entry.source.includes(".") ? entry.source : null);
  const app = props.apps.find((app) => app.id === appId);
  const icon =
    app?.icon ??
    (entry.action.startsWith("service.") || entry.action.startsWith("zigbee.")
      ? zigbee
      : entry.run || entry.action === "workflow.run"
        ? automationsApp.icon
        : null);
  if (icon) {
    return (
      <AppIcon
        appId={app?.id}
        icon={icon}
        className="size-8 shrink-0 [&_svg]:size-[18px]"
      />
    );
  }
  const Icon = iconOf(entry);
  return (
    <span className="grid size-8 shrink-0 place-items-center">
      <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
    </span>
  );
}

export type ListContext = {
  where: Where;
  apps: readonly AppInfo[];
  rooms: RoomNames;
  heatsOnly?: HeatsOnly;
};

/** Which of some devices are thermostats that only heat, or not known. */
export function heatsOnlyIn(devices: readonly DeviceInfo[]): HeatsOnly {
  return (id) => {
    const thermostat = devices
      .find((device) => device.id === id)
      ?.capabilities.find(isThermostat);
    return !thermostat || !hasModeControl(thermostat.features);
  };
}

// A row renders again only when its entry or the list's context changes, so
// an older page or an entry arriving live renders its own rows, not all.
export const ActivityRow = memo(function ActivityRow(props: {
  entry: ActivityInfo;
  context: ListContext;
}) {
  const { entry, context } = props;
  const clock = useHomeClock();
  const unit = useTemperatureUnit() ?? "celsius";
  const { language } = useWords(logWords);
  const words = activityWords(
    language,
    clock,
    entry,
    context.where,
    context.rooms,
    unit,
    context.heatsOnly,
  );
  return (
    <div className="flex min-h-9 min-w-0 items-center gap-3">
      <Mark entry={entry} apps={context.apps} />
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5 text-sm font-medium",
            words.problem && "text-destructive",
          )}
        >
          {words.problem && (
            <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          <span className="truncate">{words.title}</span>
        </span>
        {words.detail && (
          <span className="truncate text-[13px] font-medium text-muted-foreground">
            {words.detail}
          </span>
        )}
      </span>
      <time
        dateTime={entry.at}
        className="shrink-0 text-[13px] font-medium text-muted-foreground tabular-nums"
      >
        {clock.timeText(Date.parse(entry.at))}
      </time>
    </div>
  );
});

/** A run's row, with what it did under it once someone opens it. */
export function FoldedRow(props: { row: Folded; context: ListContext }) {
  const { row, context } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  const { words } = useWords(logWords);
  if (row.under.length === 0) {
    return <ActivityRow entry={row.entry} context={context} />;
  }
  return (
    <div className="flex flex-col gap-2">
      <ActivityRow entry={row.entry} context={context} />
      <Button
        variant="link"
        size="label"
        className="ms-11 self-start"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
      >
        {open ? words.hideWhatItDid : words.showWhatItDid(row.under.length)}
      </Button>
      {open && (
        <ul id={id} className="m-0 ms-11 flex list-none flex-col gap-3 p-0">
          {row.under.map((entry) => (
            <li key={entry.id}>
              <ActivityRow entry={entry} context={context} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Three rows' shape at once while the log loads, never a blank page. */
export function ActivitySkeleton() {
  const { words } = useWords(logWords);
  return (
    <div
      aria-busy="true"
      aria-label={words.loading}
      className="flex flex-col gap-3"
    >
      {[62, 48, 56].map((width) => (
        <div key={width} className="flex min-h-9 items-center gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <span className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3" style={{ width: `${width}%` }} />
            <Skeleton className="h-2.5 w-1/4" />
          </span>
          <Skeleton className="h-2.5 w-9" />
        </div>
      ))}
    </div>
  );
}

/** Why the log is not shown, and how to try again. */
export function ActivityProblem(props: {
  what: string;
  // Why it didn't load.
  reason?: string;
  onRetry: () => void;
}) {
  const { language, words } = useWords(shellWords);
  return (
    <div className="flex flex-col items-start gap-2">
      <Problem title={props.what}>
        {props.reason ?? problemReason(language, undefined)}
      </Problem>
      <Button variant="outline" size="sm" onClick={props.onRetry}>
        {words.tryAgain}
      </Button>
    </div>
  );
}

/** What a list says at its end: Show older, or how far back it goes. */
export function ActivityEnd(props: {
  more: boolean;
  older: ActivityState;
  // Why older activity didn't load.
  problem?: string;
  end: string;
  onOlder: () => void;
}) {
  const { words } = useWords(logWords);
  if (props.older === "failed") {
    return (
      <ActivityProblem
        what={words.olderDidntLoad}
        reason={props.problem}
        onRetry={props.onOlder}
      />
    );
  }
  if (props.more) {
    return (
      <Button
        variant="outline"
        className="self-center"
        disabled={props.older === "loading"}
        onClick={props.onOlder}
      >
        {props.older === "loading" ? words.loadingOlder : words.showOlder}
      </Button>
    );
  }
  return (
    <p className="m-0 text-center text-[13px] font-medium text-muted-foreground">
      {props.end}
    </p>
  );
}
