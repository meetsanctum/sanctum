import {
  deviceCategoryTitle,
  historyFields,
  type CapabilityInfo,
  type DeviceInfo,
  type DeviceType,
  type HistoryKept,
  type MotionCommand,
  type Places,
  type ProbeResult,
} from "@meetsanctum/app-sdk";
import { Button, Problem, Switch, useWords } from "@meetsanctum/ui-sdk";
import {
  Activity,
  ChevronRight,
  ChevronsUpDown,
  CircleStop,
  Cpu,
  DoorOpen,
  History,
  Pencil,
  RefreshCw,
  Shapes,
  SlidersHorizontal,
  Thermometer,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreDevice } from "./core-devices";
import { coreJson } from "./core-fetch";
import { CycleSettingsDialog, cycleSettingsState } from "./cycle-settings";
import {
  firmwareProblem,
  firmwareReason,
  firmwareStatus,
  updateButton,
  UpdateDialog,
  useMinuteClock,
  whyNot,
  type CheckResult,
} from "./device-firmware";
import { width } from "./device-history";
import { devicePageWords } from "./device-page-words";
import { useHistoryKept } from "./history-kept";
import {
  problemReason,
  roomName,
  showAsOf,
  shownAsTitle,
  updateDevice,
} from "./device-parts";
import {
  EditDevice,
  keepHistory,
  type EditAction,
  type Editing,
} from "./edit-device";
import { hasMotionSettings, motionOf, MotionSettings } from "./motion-settings";
import { readsClimate } from "./readings";
import { RepairDevice } from "./repair-device";
import { ShowAsDialog, showsAsInDialog } from "./show-as-dialog";

// A device's Settings, the last page of its detail, for every device: a
// column of cards, as Settings has them. General has its name, its room and
// what it is shown as where it may be shown as another type; Show on Home is
// the header's On Home. A card for what it does follows where that has a
// setting: a sensor's Readings, a motion sensor's Motion, a machine's
// Running and Finished. Firmware and Connection has its firmware's version
// and how a check or an update goes, then Update where one is ready, its
// checks, dimmed with why where they cannot run, and Repair where its driver
// says how to set it right. History keeps its history or, asking first,
// deletes it. Remove device is last, on its own, and asks first. What a row
// could not do says so under its card and is announced; a save's answer
// shows at once, unless the device has changed live since, which is newer.

type CardId = "general" | "readings" | "firmware" | "history";
type Failure = { card: CardId; title: string; reason: string };
type Dialog = "showAs" | "motion" | "cycle" | "update";

export function DeviceSettings(props: {
  device: DeviceInfo;
  /** The home's devices, for an update that waits on another's. */
  devices: readonly DeviceInfo[];
  rooms: Places["rooms"];
  /** Its driver's name, which its dialogs say where it can't help. */
  appName: string | null;
  /** The device as the core answered a change with. */
  onChanged: (device: DeviceInfo) => void;
  onRemoved: (id: string) => void;
}) {
  const { device, onChanged } = props;
  const { language, words: allWords } = useWords(devicePageWords);
  const words = allWords.settings;
  const now = useMinuteClock();
  // What the last check found, until the next one.
  const [result, setResult] = useState<CheckResult>();
  const [failure, setFailure] = useState<Failure>();
  // What a screen reader hears of an outcome: a check's, a stop's or a
  // repair's.
  const [announcement, setAnnouncement] = useState("");
  // The dialog a row opened, with the device as it was then: one object
  // while it is open, so drawing the page again keeps what it holds.
  const [editing, setEditing] = useState<Editing>();
  const edit = (action: EditAction) => setEditing({ action, device });
  const [dialog, setDialog] = useState<Dialog>();
  const [repairing, setRepairing] = useState<DeviceInfo>();
  const close = () => {
    setDialog(undefined);
    setRepairing(undefined);
  };

  // Whether its history is kept, for a device that has one, once known.
  const hasHistory = device.capabilities.some(
    (capability) => historyFields[capability.kind].length > 0,
  );
  const [kept, setKept] = useState<boolean>();
  // A choice made here or on another client, which its History follows.
  const historyKept = useHistoryKept();
  const { heard } = historyKept;
  const chosen = (choice: boolean) => {
    setKept(choice);
    heard(choice);
  };
  useEffect(() => {
    if (historyKept.kept !== undefined) setKept(historyKept.kept);
  }, [historyKept.kept]);
  useEffect(() => {
    if (!hasHistory) return;
    let current = true;
    void coreJson<HistoryKept[]>("/api/history/devices")
      .then((histories) => {
        const own = histories.find((each) => each.device === device.id);
        // A choice made here meanwhile is newer than this read.
        if (current && own) setKept((known) => known ?? own.kept);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [hasHistory, device.id]);

  // The device as last drawn: an answer applies only while it still is, as
  // a live message that came meanwhile is newer.
  const latest = useRef(device);
  latest.current = device;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latestSave.current.clear();
      commandAttempts.current.clear();
    };
  }, []);
  const answered = (before: DeviceInfo, response: DeviceInfo) => {
    if (mounted.current && latest.current === before) onChanged(response);
  };

  const failed = (card: CardId, title: string, reason: string) => {
    setFailure({ card, title, reason });
    setAnnouncement(`${title}. ${reason}`);
  };
  const trying = () => {
    setAnnouncement("");
    setFailure(undefined);
  };

  // Only the latest change of its kind applies its answer or says that it
  // failed.
  const latestSave = useRef(new Map<string, symbol>());
  const saveChoice = async (
    changes:
      | { roomId: string | null }
      | { shownAs: DeviceType | null }
      | { inRoomSummaries: boolean }
      | { name: string },
  ) => {
    const attempt = Symbol();
    const kind = Object.keys(changes)[0]!;
    latestSave.current.set(kind, attempt);
    trying();
    const before = latest.current;
    try {
      const response = await updateDevice(device.id, changes);
      if (latestSave.current.get(kind) === attempt) answered(before, response);
      return true;
    } catch (error) {
      if (latestSave.current.get(kind) === attempt)
        failed(
          "inRoomSummaries" in changes ? "readings" : "general",
          "roomId" in changes
            ? words.notMoved(device.name)
            : "inRoomSummaries" in changes
              ? changes.inRoomSummaries
                ? words.notIncluded(device.name)
                : words.notLeftOut(device.name)
              : "name" in changes
                ? allWords.edit.notRenamed(device.name)
                : words.notShownAs(
                    device.name,
                    shownAsTitle(language, device, changes.shownAs),
                  ),
          problemReason(language, error),
        );
      return false;
    } finally {
      if (latestSave.current.get(kind) === attempt) {
        latestSave.current.delete(kind);
      }
    }
  };

  const keep = () => {
    trying();
    keepHistory(device.id, true)
      .then(() => chosen(true))
      .catch((error: unknown) =>
        failed(
          "history",
          words.historyNotKept(device.name),
          problemReason(language, error),
        ),
      );
  };

  // How an update that ended takes the place of what a check found before.
  const state = device.firmware?.state;
  const isRunning = state === "updating" || state === "waiting";
  const wasRunning = useRef(isRunning);
  useEffect(() => {
    if (wasRunning.current && !isRunning) setResult(undefined);
    wasRunning.current = isRunning;
  }, [isRunning]);

  const requestFirmware = async (hook: "check" | "update" | "stop") => {
    const before = latest.current;
    const response = await coreDevice(`/api/devices/firmware/${hook}`, {
      method: "POST",
      json: { id: device.id },
    });
    if (!mounted.current || latest.current !== before) return latest.current;
    onChanged(response);
    return response;
  };

  const check = async () => {
    trying();
    setResult({ kind: "checking" });
    try {
      const checked = await requestFirmware("check");
      setResult({ kind: "checked" });
      setAnnouncement(
        checked.firmware?.state === "available" ||
          checked.firmware?.state === "failed"
          ? words.updateAvailable(device.name)
          : words.upToDate(device.name),
      );
    } catch (error) {
      setResult(undefined);
      const notice = firmwareProblem(
        language,
        device,
        "check",
        error,
        props.appName,
      );
      failed("firmware", notice.title, notice.reason);
    }
  };

  const probe = async () => {
    trying();
    setResult({ kind: "probing" });
    try {
      const { answeredInMs } = await coreJson<ProbeResult>(
        "/api/devices/probe",
        { method: "POST", json: { id: device.id } },
      );
      setResult({ kind: "probed", answeredInMs });
      setAnnouncement(
        answeredInMs === null
          ? words.didntAnswer(device.name)
          : words.connected(device.name),
      );
    } catch (error) {
      setResult(undefined);
      failed(
        "firmware",
        words.connectionNotChecked(device.name),
        firmwareReason(language, error, "check", props.appName),
      );
    }
  };

  const stop = async () => {
    trying();
    setResult(undefined);
    try {
      await requestFirmware("stop");
      setAnnouncement(words.updateStopped(device.name));
    } catch (error) {
      const notice = firmwareProblem(
        language,
        device,
        "stop",
        error,
        props.appName,
      );
      failed("firmware", notice.title, notice.reason);
    }
  };

  // A motion sensor's setting, sent as the tiles send theirs: the answer
  // shows it pending, unless the device has changed live since, or a later
  // setting of the same part went out.
  const commandAttempts = useRef(new Map<string, symbol>());
  const command = async (
    _: DeviceInfo,
    capability: string,
    asked: MotionCommand,
  ) => {
    const attempt = Symbol();
    commandAttempts.current.set(capability, attempt);
    const before = latest.current;
    try {
      const answer = await coreJson<CapabilityInfo>("/api/devices/command", {
        method: "POST",
        json: { device: device.id, capability, command: asked },
      });
      if (commandAttempts.current.get(capability) === attempt)
        answered(before, {
          ...before,
          capabilities: before.capabilities.map((each) =>
            each.id === answer.id ? answer : each,
          ),
        });
    } finally {
      if (commandAttempts.current.get(capability) === attempt) {
        commandAttempts.current.delete(capability);
      }
    }
  };

  // A machine's Running and finished: the answer is the device as it now
  // is, unless it has changed live since.
  const saveCycle = async (change: Record<string, number | null>) => {
    const before = latest.current;
    const response = await coreDevice("/api/devices/cycle-settings", {
      method: "POST",
      json: { id: device.id, ...change },
    });
    answered(before, response);
  };

  const room = props.rooms.find((each) => each.id === device.roomId);
  const showAs = showAsOf(language, device);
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
  // What its readings count for, as the line under the switch names it.
  const environment = deviceCategoryTitle(language, "environment");
  const summaries = room ? words.and(room.name, environment) : environment;
  const included = device.inRoomSummaries !== false;
  const isChecking = result?.kind === "checking" || result?.kind === "probing";
  const noUpdate = whyNot(language, device, "update");
  const noProbe = whyNot(language, device, "probe");
  const update = updateButton(language, device, props.devices);
  const status = firmwareStatus(language, device, props.devices, result, now);
  const failureOf = (card: CardId) =>
    failure?.card === card ? failure : undefined;

  return (
    <div
      lang={language}
      className={`${width} flex flex-col gap-6 [--history-width:520px]`}
    >
      <SettingsCard title={words.general} failure={failureOf("general")}>
        <OpenRow
          icon={Pencil}
          label={words.name}
          value={device.name}
          onClick={() => edit("rename")}
        />
        <PickerRow
          icon={DoorOpen}
          label={words.room}
          value={roomName(props.rooms, device.roomId) ?? allWords.noRoom}
        >
          <DropdownMenuRadioGroup
            value={device.roomId ?? noRoom}
            onValueChange={(value) =>
              void saveChoice({ roomId: value === noRoom ? null : value })
            }
          >
            {props.rooms.map((each) => (
              <DropdownMenuRadioItem key={each.id} value={each.id}>
                {each.name}
              </DropdownMenuRadioItem>
            ))}
            <DropdownMenuRadioItem value={noRoom}>
              {allWords.noRoom}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </PickerRow>
        {showAs && showsAsInDialog(device) ? (
          <OpenRow
            icon={Shapes}
            label={words.showAs}
            value={shownAsTitle(language, device, device.type)}
            onClick={() => setDialog("showAs")}
          />
        ) : showAs ? (
          <PickerRow
            icon={Shapes}
            label={words.showAs}
            value={shownAsTitle(language, device, device.type)}
          >
            <DropdownMenuRadioGroup
              value={showAs.current}
              onValueChange={(value) =>
                void saveChoice({ shownAs: showAs.choice(value) })
              }
            >
              {showAs.options.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  {option.title}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </PickerRow>
        ) : null}
      </SettingsCard>
      {readsClimate(device) && (
        <SettingsCard title={words.readings} failure={failureOf("readings")}>
          <SwitchRow
            icon={Thermometer}
            label={words.inRoomSummaries}
            detail={
              included ? words.countsFor(summaries) : words.leftOutOf(summaries)
            }
            checked={included}
            onCheckedChange={(checked) =>
              void saveChoice({ inRoomSummaries: checked })
            }
          />
        </SettingsCard>
      )}
      {motion && (
        <SettingsCard title={words.motion}>
          <OpenRow
            icon={SlidersHorizontal}
            label={words.motionSettings}
            detail={noMotionSettings}
            disabled={noMotionSettings !== null}
            onClick={() => setDialog("motion")}
          />
        </SettingsCard>
      )}
      {cycle && (
        <SettingsCard title={words.runningAndFinishedTitle}>
          <OpenRow
            icon={SlidersHorizontal}
            label={words.runningAndFinished}
            detail={noCycleSettings}
            disabled={noCycleSettings !== null}
            onClick={() => setDialog("cycle")}
          />
        </SettingsCard>
      )}
      <SettingsCard
        title={words.firmwareAndConnection}
        failure={failureOf("firmware")}
      >
        {(device.firmware?.version || status) && (
          <div className="flex min-h-10 items-center gap-3 px-2.5 py-2">
            <RowText
              icon={Cpu}
              label={words.firmware}
              detail={
                status && [status.text, status.then].filter(Boolean).join(" · ")
              }
            />
            {device.firmware?.version && (
              <span className="text-sm text-muted-foreground">
                {device.firmware.version}
              </span>
            )}
            {update && (
              <Button
                size="sm"
                className="shrink-0"
                disabled={update.disabled}
                onClick={() => setDialog("update")}
              >
                {update.label}
              </Button>
            )}
          </div>
        )}
        {isRunning ? (
          <OpenRow
            icon={CircleStop}
            label={state === "waiting" ? words.cancelUpdate : words.stopUpdate}
            chevron={false}
            onClick={() => void stop()}
          />
        ) : (
          !update && (
            <OpenRow
              icon={RefreshCw}
              label={words.checkForUpdate}
              detail={noUpdate}
              chevron={false}
              disabled={isChecking || noUpdate !== null}
              onClick={() => void check()}
            />
          )
        )}
        <OpenRow
          icon={Activity}
          label={words.checkConnection}
          detail={noProbe}
          chevron={false}
          disabled={isChecking || noProbe !== null}
          onClick={() => void probe()}
        />
        {device.problem?.repair && (
          <OpenRow
            icon={Wrench}
            label={words.repair}
            onClick={() => setRepairing(device)}
          />
        )}
      </SettingsCard>
      {hasHistory && kept !== undefined && (
        <SettingsCard title={words.history} failure={failureOf("history")}>
          <SwitchRow
            icon={History}
            label={words.keepHistory}
            checked={kept}
            // Not keeping it deletes it, so that asks first.
            onCheckedChange={(checked) => (checked ? keep() : edit("forget"))}
          />
        </SettingsCard>
      )}
      <Button
        variant="destructive"
        className="self-start"
        onClick={() => edit("remove")}
      >
        {words.removeDevice}
      </Button>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <EditDevice
        editing={editing}
        appName={props.appName}
        onClose={() => setEditing(undefined)}
        onChanged={(response) => {
          if (editing) answered(editing.device, response);
        }}
        onRemoved={props.onRemoved}
        onForgotten={() => chosen(false)}
      />
      <ShowAsDialog
        device={dialog === "showAs" ? device : undefined}
        roomName={room?.name ?? null}
        onShowAs={(_, shownAs) => saveChoice({ shownAs })}
        onName={(_, name) => void saveChoice({ name })}
        onClose={close}
      />
      <MotionSettings
        device={dialog === "motion" ? device : undefined}
        appName={props.appName}
        onClose={close}
        onCommand={command}
      />
      <CycleSettingsDialog
        device={dialog === "cycle" ? device : undefined}
        onClose={close}
        onSave={(_, change) => saveCycle(change)}
      />
      <RepairDevice
        device={repairing}
        devices={props.devices}
        appName={props.appName}
        onClose={close}
        // The device's live updates bring its state, which a reply that
        // arrives later must not undo.
        onRepaired={() => setAnnouncement(words.repaired(device.name))}
      />
      <UpdateDialog
        device={dialog === "update" ? device : undefined}
        appName={props.appName}
        onClose={close}
        // The newest action leads the line, not an earlier check.
        onUpdate={async () => {
          await requestFirmware("update");
          setResult(undefined);
        }}
      />
    </div>
  );
}

const noRoom = "none";

// A card of rows under its heading, in Title Case as Settings' are, with
// what one of its rows couldn't do under it.
function SettingsCard(props: {
  title: string;
  failure?: Failure;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3
        id={id}
        className="m-0 px-2.5 text-[13px] leading-[18px] font-medium text-(--silver)"
      >
        {props.title}
      </h3>
      <div className="flex flex-col rounded-lg bg-card p-1.5 text-card-foreground">
        {props.children}
      </div>
      {props.failure && (
        <Problem title={props.failure.title} announce={false}>
          {props.failure.reason}
        </Problem>
      )}
    </section>
  );
}

// A row's icon alone in its 32 px place, its name and a line under it.
function RowText(props: {
  icon: LucideIcon;
  label: ReactNode;
  detail?: ReactNode;
  detailId?: string;
}) {
  const Icon = props.icon;
  return (
    <>
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center"
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span className="text-sm font-medium">{props.label}</span>
        {props.detail && (
          <span
            id={props.detailId}
            className="text-[13px] font-medium text-muted-foreground"
          >
            {props.detail}
          </span>
        )}
      </span>
    </>
  );
}

// A row pressed whole: one that opens a dialog ends in a chevron, with its
// value before it; one that acts at once has none. One that can't run is
// dimmed in place, with why under its name.
function OpenRow({
  icon,
  label,
  value,
  detail,
  chevron = true,
  trailing,
  ...button
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  detail?: ReactNode;
  chevron?: boolean;
  trailing?: LucideIcon;
} & Omit<ComponentProps<typeof Button>, "variant" | "size" | "children">) {
  const Trailing = trailing ?? ChevronRight;
  return (
    <Button variant="row" size="row" {...button}>
      <RowText icon={icon} label={label} detail={detail} />
      {value && (
        <span className="max-w-[50%] truncate text-sm text-muted-foreground">
          {value}
        </span>
      )}
      {chevron && (
        <Trailing
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      )}
    </Button>
  );
}

// A row whose value is picked from a menu under it, as a room.
function PickerRow(props: {
  icon: LucideIcon;
  label: string;
  value: string;
  children: ReactNode;
}) {
  const language = useWords(devicePageWords).language;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <OpenRow
          icon={props.icon}
          label={props.label}
          value={props.value}
          trailing={ChevronsUpDown}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent lang={language} align="end" className="w-48">
        {props.children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A setting that is on or off, its name its switch's label and the line
// under it what it does.
function SwitchRow(props: {
  icon: LucideIcon;
  label: string;
  detail?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-10 items-center gap-3 px-2.5 py-2">
      <RowText
        icon={props.icon}
        label={<label htmlFor={id}>{props.label}</label>}
        detail={props.detail}
        detailId={`${id}-detail`}
      />
      <Switch
        id={id}
        checked={props.checked}
        onCheckedChange={props.onCheckedChange}
        aria-describedby={props.detail ? `${id}-detail` : undefined}
      />
    </div>
  );
}
