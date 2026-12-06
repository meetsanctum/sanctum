import {
  lowCharge,
  maintenanceOf,
  type AppInfo,
  type DeviceInfo,
  type Language,
  type Room,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { Button, Problem, useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  Battery,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  Check,
  CircleStop,
  EllipsisVertical,
  RefreshCw,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { Row, Section, SettingsPageBar } from "./components";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreJson } from "./core-fetch";
import {
  firmwareProblem,
  firmwareStatus,
  updateButton,
  UpdateDialog,
  useMinuteClock,
  type Status,
} from "./device-firmware";
import { DeviceIcon, roomName } from "./device-parts";
import {
  batteryOrder,
  lowBatteryText,
  quietText,
  updatesOf,
} from "./maintenance";
import { maintenanceWords } from "./maintenance-words";
import { DeviceLine } from "./device-line";

// Maintenance: what the home's devices need from the household, the same on
// every client. Settings has a section of what's due, second after Needs
// attention: a device on a battery gone quiet and a low battery each a row,
// updates one row that opens the Maintenance page, a page of Settings with
// Done, which the dashboard's Batteries tile opens too. The page lists every
// device on a battery, the next to replace first, and every update, each
// with its button. A row shown here keeps its place until the page closes,
// saying how it was put right, so nothing moves under the pointer.

// A charge that rises this much at once is a new battery, as the core
// reckons it for the activity log.
const newBatteryRise = 25;

type MaintenanceWords = (typeof maintenanceWords)[Language];

// How long ago something was, in whole minutes: "5 minutes ago".
const agoText = (words: MaintenanceWords, at: string, now: number) =>
  words.ago(Math.floor(Math.max(0, now - Date.parse(at)) / 60_000));

/** Where a device is and what its driver calls it, after what leads its line. */
function whereLine(
  words: MaintenanceWords,
  device: DeviceInfo,
  rooms: readonly Room[],
) {
  return [
    roomName(rooms, device.roomId) ?? words.noRoom,
    device.driverName !== device.name ? device.driverName : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// How a row was when its latest battery problem started.
type First = {
  need: ReturnType<typeof maintenanceOf>;
  battery: number | null;
  // Whether the device has said its battery is low since, itself.
  saidLow: boolean;
  lastSeenAt: string | null;
};

const firstOf = (device: DeviceInfo, need: First["need"]): First => ({
  need,
  battery: device.battery,
  saidLow: device.batteryLow === true,
  lastSeenAt: device.lastSeenAt,
});

/**
 * Rows in the order they were first shown, new ones after them, each with
 * how it was then: a row stays while the page is open, even once it is put
 * right, unless its device is removed.
 */
function useKept(
  shown: readonly DeviceInfo[],
  devices: readonly DeviceInfo[],
  now: number,
) {
  const kept = useRef(new Map<string, { first: First; need: First["need"] }>());
  for (const device of shown) {
    if (!kept.current.has(device.id)) {
      const need = maintenanceOf(device, now);
      kept.current.set(device.id, { first: firstOf(device, need), need });
    }
  }
  return [...kept.current].flatMap(([id, row]) => {
    const device = devices.find((each) => each.id === id);
    if (!device) {
      kept.current.delete(id);
      return [];
    }
    const need = maintenanceOf(device, now);
    if (
      (need === "quiet" || need === "battery") &&
      row.need !== "quiet" &&
      row.need !== "battery"
    ) {
      row.first = firstOf(device, need);
    }
    if (device.batteryLow === true) row.first.saidLow = true;
    row.need = need;
    return [{ device, first: row.first }];
  });
}

/** What leads a battery's line: why it is to replace, how it was put right, or that its charge isn't known yet. */
function batteryStatus(
  language: Language,
  clock: HomeClock,
  device: DeviceInfo,
  first: First,
  now: number,
  // Whether its charge sits beside the line, so the line leaves it out.
  isBeside: boolean,
): Status | null {
  const words = maintenanceWords[language];
  const need = maintenanceOf(device, now);
  if (need === "quiet")
    return { text: quietText(language, clock, device, now), tone: "problem" };
  if (need === "battery") {
    return {
      text: lowBatteryText(language, isBeside ? undefined : lowCharge(device)),
      tone: "problem",
    };
  }
  if (first.need === "quiet" || first.need === "battery") {
    if (
      device.battery !== null &&
      first.battery !== null &&
      device.battery - first.battery >= newBatteryRise
    ) {
      return { text: words.newBattery(first.battery), tone: "done" };
    }
    // The device said its battery was low and no longer does.
    if (first.saidLow && device.batteryLow !== true) {
      return { text: words.noLongerLow, tone: "done" };
    }
    if (
      first.need === "quiet" &&
      device.lastSeenAt !== null &&
      first.lastSeenAt !== null &&
      Date.parse(device.lastSeenAt) > Date.parse(first.lastSeenAt)
    ) {
      return {
        text: words.heardFrom(agoText(words, device.lastSeenAt, now)),
        tone: "done",
      };
    }
  }
  // It says whether its battery is low, and no charge so far.
  if (device.battery === null && device.batteryLow === false) {
    return { text: words.notLow, tone: "plain" };
  }
  if (device.battery === null) {
    const kinds = new Set(device.capabilities.map((each) => each.kind));
    return {
      text: kinds.has("sensor")
        ? words.chargeWithReading
        : kinds.has("button")
          ? words.chargeWhenPressed
          : words.chargeWhenReports,
      tone: "plain",
    };
  }
  return null;
}

/** What an update's row says once a check found none to start, while it stays. */
function upToDateStatus(
  words: MaintenanceWords,
  device: DeviceInfo,
  now: number,
): Status | null {
  const { firmware } = device;
  if (firmware?.state !== "current") return null;
  return {
    text: firmware.checkedAt
      ? words.upToDateChecked(agoText(words, firmware.checkedAt, now))
      : words.upToDate,
    tone: "done",
  };
}

/** The charge at the end of a battery's row, with a glyph of how full it is. */
function Charge(props: { device: DeviceInfo; now: number }) {
  const { device } = props;
  const { words } = useWords(maintenanceWords);
  const isQuiet = maintenanceOf(device, props.now) === "quiet";
  if ((device.battery === null && !device.batteryLow) || isQuiet) {
    return (
      <span
        className="w-16 shrink-0 text-end text-[15px] font-medium text-muted-foreground tabular-nums"
        aria-label={
          device.battery === null
            ? words.chargeNotKnown
            : words.lastAt(device.battery)
        }
      >
        {device.battery === null ? "–" : words.percent(device.battery)}
      </span>
    );
  }
  const isLow = maintenanceOf(device, props.now) === "battery";
  // The device says its battery is low, without a charge.
  if (device.battery === null) {
    return (
      <span className="flex w-16 shrink-0 items-center justify-end gap-1.5 text-[15px] font-medium text-destructive">
        <BatteryWarning aria-hidden="true" className="size-5" />
        {words.low}
      </span>
    );
  }
  const Glyph = isLow
    ? BatteryWarning
    : device.battery < 50
      ? BatteryLow
      : device.battery < 80
        ? BatteryMedium
        : BatteryFull;
  return (
    <span
      className={cn(
        "flex w-16 shrink-0 items-center justify-end gap-1.5 text-[15px] font-medium tabular-nums",
        isLow && "text-destructive",
      )}
    >
      <Glyph
        aria-hidden="true"
        className={cn("size-5", !isLow && "text-muted-foreground")}
      />
      {words.percent(device.battery)}
    </span>
  );
}

// A row that says there is nothing here, with a check in a round, which
// says it is done, or a glyph alone.
function QuietRow(props: { icon: ReactNode; title: string; detail: string }) {
  return (
    <li className="flex items-center gap-3">
      {props.icon}
      <Row title={props.title} detail={props.detail} />
    </li>
  );
}

const doneRound = (
  <span
    aria-hidden="true"
    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
  >
    <Check className="size-4" strokeWidth={2.5} />
  </span>
);

const plainIcon = (Icon: typeof Battery) => (
  <span
    aria-hidden="true"
    className="flex size-8 shrink-0 items-center justify-center"
  >
    <Icon className="size-4" />
  </span>
);

// An update under way or waiting stops from its menu, never where Update
// was.
function RunningMenu(props: { device: DeviceInfo; onStop: () => void }) {
  const { device } = props;
  const { language, words } = useWords(maintenanceWords);
  const state = device.firmware?.state;
  if (state !== "updating" && state !== "waiting") return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={words.more(device.name)}
          className="ms-auto"
        >
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent lang={language} align="end" className="w-56">
        {device.firmware?.version && (
          <DropdownMenuLabel>
            {words.firmware(device.firmware.version)}
          </DropdownMenuLabel>
        )}
        <DropdownMenuItem onSelect={props.onStop}>
          <CircleStop />
          {state === "waiting" ? words.cancelUpdate : words.stopUpdate}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type UpdateProblem = {
  id: string;
  action: "check" | "stop";
  title: string;
  reason: string;
};

/**
 * The Maintenance page: every device on a battery, the next to replace
 * first, with its charge at the end, and every update, each with Update or
 * Try again, and Check for updates for the rest.
 */
export function MaintenancePage(props: {
  devices: readonly DeviceInfo[];
  rooms: readonly Room[];
  apps: readonly AppInfo[];
  onDone: () => void;
  // The page under it in Settings, which Back returns to: without one it
  // was opened from elsewhere, and Done closes it.
  backTo?: string;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(maintenanceWords);
  const { devices, rooms } = props;
  const now = useMinuteClock();
  const batteries = useKept(batteryOrder(devices, now), devices, now);
  const pendingUpdates = updatesOf(devices);
  const updates = useKept(pendingUpdates, devices, now);
  // The device whose update someone is about to start.
  const [updating, setUpdating] = useState<DeviceInfo>();
  // Whether Check for updates is under way, and what it couldn't check.
  const [checking, setChecking] = useState(false);
  // What didn't happen, one for each device it didn't happen to.
  const [problems, setProblems] = useState<UpdateProblem[]>([]);
  // What a screen reader hears of an outcome.
  const [announcement, setAnnouncement] = useState("");

  const appName = (device: DeviceInfo) =>
    props.apps.find((app) => app.id === device.driver)?.name ?? null;
  const updatable = devices.filter((device) => device.firmware?.updatable);
  const current = updatable.filter(
    (device) => device.firmware?.state === "current",
  );
  const upToDate = current.length;
  const hasUnchecked = updatable.some(
    (device) => device.firmware?.state === null,
  );
  const checked = current
    .map((device) => device.firmware?.checkedAt)
    .filter((at): at is string => !!at)
    .sort();
  // The group was checked only as recently as its least recent member.
  const lastChecked =
    checked.length === current.length ? checked[0] : undefined;
  const updatesHint = [
    pendingUpdates.length > 0 ? words.updates(pendingUpdates.length) : null,
    upToDate > 0
      ? lastChecked && now - Date.parse(lastChecked) < 24 * 60 * 60_000
        ? words.devicesUpToDateChecked(
            upToDate,
            agoText(words, lastChecked, now),
          )
        : words.devicesUpToDate(upToDate)
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Each device that can be asked, one after another; one that sleeps is
  // asked by its driver when it wakes.
  const checkAll = async () => {
    setChecking(true);
    setProblems([]);
    const asked = updatable.filter(
      (device) =>
        !device.firmware?.sleeps &&
        device.firmware?.state !== "updating" &&
        device.firmware?.state !== "waiting",
    );
    const failed: UpdateProblem[] = [];
    for (const device of asked) {
      try {
        await coreJson<DeviceInfo>("/api/devices/firmware/check", {
          method: "POST",
          json: { id: device.id },
        });
      } catch (error) {
        failed.push({
          id: device.id,
          action: "check",
          ...firmwareProblem(language, device, "check", error, appName(device)),
        });
      }
    }
    setChecking(false);
    setProblems(failed);
    setAnnouncement(
      failed.length > 0
        ? failed.map((each) => `${each.title}. ${each.reason}`).join(" ")
        : words.checked,
    );
  };

  const stop = async (device: DeviceInfo) => {
    try {
      await coreJson<DeviceInfo>("/api/devices/firmware/stop", {
        method: "POST",
        json: { id: device.id },
      });
      setProblems((before) =>
        before.filter(
          (each) => each.id !== device.id || each.action !== "stop",
        ),
      );
      setAnnouncement(words.stopped(device.name));
    } catch (error) {
      const failed: UpdateProblem = {
        id: device.id,
        action: "stop",
        ...firmwareProblem(language, device, "stop", error, appName(device)),
      };
      setProblems((before) => [
        ...before.filter((each) => each.id !== device.id),
        failed,
      ]);
      setAnnouncement(`${failed.title}. ${failed.reason}`);
    }
  };

  return (
    <div lang={language} className="contents">
      <SettingsPageBar
        title={words.title}
        titleLang={language}
        backTo={props.backTo}
        onBack={props.onDone}
      />
      <Section
        id="maintenance-batteries"
        title={words.batteriesTitle}
        hint={
          batteries.length > 0
            ? words.batteriesHint(batteries.length)
            : undefined
        }
      >
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {batteries.length === 0 && (
            <QuietRow
              icon={plainIcon(Battery)}
              title={words.noBatteries}
              detail={words.noBatteriesDetail}
            />
          )}
          {batteries.map(({ device, first }) => (
            <li key={device.id} className="flex items-center gap-3">
              <DeviceIcon device={device} />
              <DeviceLine
                device={device}
                status={batteryStatus(
                  language,
                  clock,
                  device,
                  first,
                  now,
                  true,
                )}
                detail={whereLine(words, device, rooms)}
              />
              <Charge device={device} now={now} />
            </li>
          ))}
        </ul>
      </Section>
      {updatable.length > 0 && (
        <Section
          id="maintenance-updates"
          title={words.updatesTitle}
          hint={updatesHint || undefined}
          action={
            <Button
              variant="outline"
              size="sm"
              disabled={checking}
              onClick={() => void checkAll()}
            >
              {checking ? words.checking : words.checkForUpdates}
            </Button>
          }
        >
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {updates.length === 0 && (
              <QuietRow
                // No check while one isn't known to be up to date.
                icon={hasUnchecked ? plainIcon(RefreshCw) : doneRound}
                title={hasUnchecked ? words.notChecked : words.allUpToDate}
                detail={
                  hasUnchecked
                    ? words.notCheckedDetail
                    : words.allUpToDateDetail
                }
              />
            )}
            {updates.map(({ device }) => {
              const button = updateButton(language, device, devices);
              return (
                <li key={device.id} className="flex items-center gap-3">
                  <DeviceIcon device={device} />
                  <DeviceLine
                    device={device}
                    status={
                      firmwareStatus(
                        language,
                        device,
                        devices,
                        undefined,
                        now,
                      ) ?? upToDateStatus(words, device, now)
                    }
                    detail={whereLine(words, device, rooms)}
                  />
                  {button && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="ms-auto shrink-0"
                      disabled={button.disabled}
                      onClick={() => setUpdating(device)}
                    >
                      {button.label}
                    </Button>
                  )}
                  <RunningMenu
                    device={device}
                    onStop={() => void stop(device)}
                  />
                </li>
              );
            })}
            {problems.map((each) => (
              <li key={each.id}>
                <Problem title={each.title}>{each.reason}</Problem>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <UpdateDialog
        device={updating}
        appName={updating ? appName(updating) : null}
        onClose={() => setUpdating(undefined)}
        onUpdate={async (device) => {
          await coreJson<DeviceInfo>("/api/devices/firmware/update", {
            method: "POST",
            json: { id: device.id },
          });
          setAnnouncement(words.onItsWay(device.name));
        }}
      />
    </div>
  );
}
