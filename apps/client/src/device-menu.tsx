import {
  deviceCategoryTitle,
  type DeviceInfo,
  type DeviceType,
  type Places,
} from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import {
  Activity,
  CircleStop,
  DoorOpen,
  EllipsisVertical,
  History,
  House,
  Pencil,
  RefreshCw,
  Shapes,
  SlidersHorizontal,
  Thermometer,
  Trash2,
  Wrench,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { whyNot, type CheckResult } from "./device-firmware";
import { devicePageWords } from "./device-page-words";
import { showAsOf } from "./device-parts";
import { showsAsInDialog } from "./show-as-dialog";
import { cycleSettingsState } from "./cycle-settings";
import { hasMotionSettings, motionOf } from "./motion-settings";
import { readsClimate } from "./readings";

// A device's menu in Settings → Devices: its firmware's version, then
// renaming it, its room, what it is shown as where it may be shown as
// another type, whether it shows on Home, whether a sensor's readings
// count for its room's summaries, whether its history is kept, a motion sensor's settings or a machine's Running and finished, its checks, dimmed with why when they
// cannot run, Repair where its driver says how to set it right, and
// removing it.

/** What the menu asks Settings → Devices to do with a dialog. */
export type EditAction = "rename" | "forget" | "remove";

const noRoom = "none";

export function DeviceMenu(props: {
  device: DeviceInfo;
  rooms: Places["rooms"];
  result?: CheckResult;
  // Whether its history is kept; none for a device without one.
  kept?: boolean;
  onKeep: () => void;
  // Whether it is on Home, by Home's name; none until that is known.
  home?: { name: string; on: boolean };
  onHome: (on: boolean) => void;
  // Whether a sensor's readings count for its room's and the home's
  // summaries (Include in room summaries).
  onRoomSummaries: (included: boolean) => void;
  onEdit: (action: EditAction) => void;
  onRoom: (roomId: string | null) => void;
  // What it is shown as, for a device that may be shown as another type.
  onShowAs: (shownAs: DeviceType | null) => void;
  // Opens the choices as a dialog, where they are too many for a submenu.
  onShowAsDialog: () => void;
  onMotion: () => void;
  // A washing machine's, a dryer's or a dishwasher's Running and finished.
  onCycle: () => void;
  onCheck: () => void;
  onProbe: () => void;
  onStop: () => void;
  // Repair, for a device whose driver says how to set it right.
  onRepair?: () => void;
}) {
  const { device, result } = props;
  const { language, words: allWords } = useWords(devicePageWords);
  const words = allWords.menu;
  const isChecking = result?.kind === "checking" || result?.kind === "probing";
  const noUpdate = whyNot(language, device, "update");
  const noProbe = whyNot(language, device, "probe");
  const state = device.firmware?.state;
  const isRunning = state === "updating" || state === "waiting";
  const motion = motionOf(device);
  const noMotionSettings =
    motion && !hasMotionSettings(motion.features)
      ? words.noMotionSettings
      : null;
  const cycle = cycleSettingsState(device);
  const noCycleSettings =
    cycle === "noPower"
      ? words.noPower
      : cycle === "measuresTogether"
        ? words.measuresTogether
        : null;
  const showAs = showAsOf(language, device);
  // What its readings count for, as the line under the switch names it.
  const room = props.rooms.find((each) => each.id === device.roomId);
  const environment = deviceCategoryTitle(language, "environment");
  const summaries = room ? words.and(room.name, environment) : environment;
  const included = device.inRoomSummaries !== false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          lang={language}
          aria-label={words.moreOf(props.device.name)}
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
        <DropdownMenuItem onSelect={() => props.onEdit("rename")}>
          <Pencil />
          {words.rename}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <DoorOpen />
            {words.room}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent lang={language} className="w-44">
            <DropdownMenuRadioGroup
              value={props.device.roomId ?? noRoom}
              onValueChange={(value) =>
                props.onRoom(value === noRoom ? null : value)
              }
            >
              {props.rooms.map((room) => (
                <DropdownMenuRadioItem key={room.id} value={room.id}>
                  {room.name}
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value={noRoom}>
                {allWords.noRoom}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {showAs && showsAsInDialog(device) ? (
          <DropdownMenuItem onSelect={props.onShowAsDialog}>
            <Shapes />
            {words.showAsMore}
          </DropdownMenuItem>
        ) : showAs ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Shapes />
              {words.showAs}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent lang={language} className="w-44">
              <DropdownMenuRadioGroup
                value={showAs.current}
                onValueChange={(value) => props.onShowAs(showAs.choice(value))}
              >
                {showAs.options.map((option) => (
                  <DropdownMenuRadioItem key={option.id} value={option.id}>
                    {option.title}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {props.home && (
          <DropdownMenuCheckboxItem
            checked={props.home.on}
            onCheckedChange={(checked) => props.onHome(checked)}
          >
            <House />
            {words.showOn(props.home.name)}
          </DropdownMenuCheckboxItem>
        )}
        {readsClimate(device) && (
          <DropdownMenuCheckboxItem
            checked={included}
            onCheckedChange={(checked) => props.onRoomSummaries(checked)}
          >
            <Thermometer />
            <span className="flex flex-col">
              {words.inRoomSummaries}
              <span className="text-xs text-muted-foreground">
                {included
                  ? words.countsFor(summaries)
                  : words.leftOutOf(summaries)}
              </span>
            </span>
          </DropdownMenuCheckboxItem>
        )}
        {props.kept !== undefined && (
          <DropdownMenuCheckboxItem
            checked={props.kept}
            // Not keeping it deletes it, so that asks first.
            onCheckedChange={(checked) =>
              checked ? props.onKeep() : props.onEdit("forget")
            }
          >
            <History />
            {words.keepHistory}
          </DropdownMenuCheckboxItem>
        )}
        {motion && (
          <MenuCheck
            icon={SlidersHorizontal}
            label={words.motionSettings}
            why={noMotionSettings}
            disabled={noMotionSettings !== null}
            onSelect={props.onMotion}
          />
        )}
        {cycle && (
          <MenuCheck
            icon={SlidersHorizontal}
            label={words.runningAndFinished}
            why={noCycleSettings}
            disabled={noCycleSettings !== null}
            onSelect={props.onCycle}
          />
        )}
        <MenuCheck
          icon={RefreshCw}
          label={words.checkForUpdate}
          why={noUpdate}
          disabled={isChecking || isRunning || noUpdate !== null}
          onSelect={props.onCheck}
        />
        <MenuCheck
          icon={Activity}
          label={words.checkConnection}
          why={noProbe}
          disabled={isChecking || noProbe !== null}
          onSelect={props.onProbe}
        />
        {isRunning && (
          <DropdownMenuItem onSelect={props.onStop}>
            <CircleStop />
            {state === "waiting" ? words.cancelUpdate : words.stopUpdate}
          </DropdownMenuItem>
        )}
        {device.problem?.repair && props.onRepair && (
          <DropdownMenuItem onSelect={props.onRepair}>
            <Wrench />
            {words.repair}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => props.onEdit("remove")}
        >
          <Trash2 />
          {words.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A check or a motion sensor's settings in a device's menu, dimmed with why
// when it cannot run, so what exists stays where it is.
function MenuCheck(props: {
  icon: typeof RefreshCw;
  label: string;
  why: string | null;
  disabled: boolean;
  onSelect: () => void;
}) {
  const Icon = props.icon;
  return (
    <DropdownMenuItem disabled={props.disabled} onSelect={props.onSelect}>
      <Icon />
      <span className="flex flex-col">
        {props.label}
        {props.why && (
          <span className="text-xs text-muted-foreground">{props.why}</span>
        )}
      </span>
    </DropdownMenuItem>
  );
}
