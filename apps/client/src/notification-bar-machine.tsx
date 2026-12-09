import type { DeviceInfo, NotificationBarMachine } from "@meetsanctum/app-sdk";
import type { Tile } from "@meetsanctum/ui-sdk";
import { Check, ChevronRight } from "lucide-react";

import { canShowCycle } from "./device-tiles";
import { deviceTypeIcon } from "./device-type-icons";
import type { BarPage } from "./notification-bar-items";
import type { en } from "./notification-bar-words.en";

// A washing machine, a dryer or a dishwasher on the notification bar, as
// the core carries it (machine-items.ts there): its icon, its name and how
// long it has run, "Bathroom Washing Machine · 42 min", then a check in
// Leaf green and Finished, with no time, as "Everything is running" has
// its check. The icon stands still here: its tile's turns. Pressing it
// opens the machine's page, and a Finished then leaves every screen.

export type MachineView = {
  kind: "machine";
  id: string;
  device: string;
  name: string;
  icon: ReturnType<typeof deviceTypeIcon>;
  isFinished: boolean;
  value: string;
  /** What a screen reader hears of it. */
  label: string;
};

/**
 * The item as this screen shows it, or nothing where the screen can't show
 * the machine's cycle, as its tile then can't.
 */
export function machineView(
  item: NotificationBarMachine,
  devices: readonly DeviceInfo[],
  words: typeof en,
  now: number,
): MachineView | undefined {
  const device = devices.find((each) => each.id === item.device);
  if (!device || !canShowCycle(device)) return undefined;
  const isFinished = item.state === "finished";
  const minutes = Math.max(
    0,
    Math.floor((now - Date.parse(item.since)) / 60_000),
  );
  const ranFor =
    isFinished || minutes < 1 ? null : words.machineRanFor(minutes);
  return {
    kind: "machine",
    id: item.id,
    device: item.device,
    name: device.name,
    icon: deviceTypeIcon(device.type),
    isFinished,
    value: isFinished
      ? words.machineFinished
      : (ranFor ?? words.machineStarted),
    label: words.machine(device.name, !isFinished, ranFor),
  };
}

/** A machine shows on dashboards, Home among them, and its room's page. */
export function showsMachine(
  item: NotificationBarMachine,
  page: BarPage,
): boolean {
  switch (page.kind) {
    case "dashboard":
      return true;
    case "room":
      return item.room === page.id;
    case "category":
    case "other":
      return false;
  }
}

/** The machine's tile, which opens its page. */
export const machineTile = (view: MachineView, tiles: readonly Tile[]) =>
  tiles.find((tile) => tile.deviceId === view.device);

/**
 * Its mark, words and value on one line, as Sanctum's own items have
 * them, and a › since pressing it opens a page. In front of others on the
 * bar it has no ›, since the bar then opens the list.
 */
export function MachineContent(props: {
  view: MachineView;
  layout: "bar" | "front" | "row";
}) {
  const { view, layout } = props;
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center">
        <MachineMark view={view} />
      </span>
      <span
        className={`flex min-w-0 items-baseline gap-2 text-sm leading-5 ${layout === "row" ? "grow" : ""}`}
      >
        <span className="truncate">{view.name}</span>
        <span className="shrink-0 text-[var(--silver)] tabular-nums">
          {view.value}
        </span>
      </span>
      {layout !== "front" && (
        <ChevronRight
          aria-hidden="true"
          className="size-[18px] shrink-0 opacity-60"
        />
      )}
    </>
  );
}

/** Its icon while it runs, a check once it has finished, 18 px. */
export function MachineMark(props: { view: MachineView }) {
  const className = "size-[18px] shrink-0";
  if (props.view.isFinished) {
    return (
      <Check
        aria-hidden="true"
        className={`${className} text-[var(--leaf-on-carbon)]`}
      />
    );
  }
  const Icon = props.view.icon;
  return <Icon aria-hidden="true" className={className} />;
}
