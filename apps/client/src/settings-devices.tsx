import {
  historyFields,
  type AppInfo,
  type CapabilityInfo,
  type DeviceInfo,
  type DeviceType,
  type FirmwareState,
  type FoundDevice,
  type MotionCommand,
  type Places,
  type ProbeResult,
  type Room,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Problem,
  type LiveFeed,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { ChevronRight, Radio } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AddDevices } from "./add-devices";
import { AddFoundDialog, type AddFoundWork } from "./add-found-dialog";
import { categoryLooks } from "./category-looks";
import { RepairDevice } from "./repair-device";
import { Row, Section } from "./components";
import { coreDevice } from "./core-devices";
import { coreJson } from "./core-fetch";
import type { OnHome } from "./dashboards";
import {
  firmwareProblem,
  firmwareReason,
  firmwareStatus,
  updateButton,
  UpdateDialog,
  useMinuteClock,
  type CheckResult,
} from "./device-firmware";
import {
  deviceGroupOf,
  deviceGroupTitle,
  foundGroupOf,
  unknownGroup,
  type DeviceGroup,
} from "./device-groups";
import { deviceDetail, DeviceLine, deviceStatus } from "./device-line";
import { DeviceMenu } from "./device-menu";
import { devicePageWords } from "./device-page-words";
import { devicesSettingsWords } from "./devices-settings-words";
import { EditDevice, keepHistory, type Editing } from "./edit-device";
import { useAdding } from "./found-devices";
import {
  DeviceIcon,
  problemReason,
  roomName,
  shownAsTitle,
  updateDevice,
} from "./device-parts";
import type { InstalledAppsStatus } from "./installed-apps";
import { CycleSettingsDialog } from "./cycle-settings";
import { MotionSettings } from "./motion-settings";
import { useSettingsDevices } from "./settings-devices-data";
import { ShowAsDialog } from "./show-as-dialog";
import { DeviceGroupList } from "./settings-device-groups";
import {
  focusAfterAdding,
  FoundDevicesSection,
} from "./settings-found-devices";
import type { ServiceNotSetUp } from "./system-status";

// Settings → Devices, where the household manages its hardware: first a
// list of the categories the home has devices in (settings-device-groups),
// then a page for each with its devices and their rooms, for every client,
// a shared one too, to add devices, rename
// them, move them between rooms, choose whether its history is kept, which
// deletes it when not, and remove them. A device that joined again or whose
// driver cannot take it off its network can still be removed by force. A
// remote's press shows on its line for a few seconds, so pressing it shows
// that Sanctum hears it. A motion sensor's settings are changed from its
// menu, each sent at once (motion-settings.tsx), and so are a machine's
// Running and finished (cycle-settings.tsx). A device's row opens its
// detail over the page, as its tile does. Every client checks for
// firmware updates, starts and stops them and checks a device's connection,
// and its line says how that goes (device-firmware.tsx). A device on a
// battery says its charge on its line; one gone quiet or low leads it, in
// red with a sign, unless an update or a check has something to say, as
// Maintenance says it (maintenance.ts).

export function DevicesSection(props: {
  apps: AppInfo[];
  appsStatus?: InstalledAppsStatus;
  live: LiveFeed;
  // What is on Home, which a device's menu changes.
  home: OnHome;
  // Opens with Add devices, as the dashboard's setup does.
  adding?: boolean;
  // The services the home never set up, for Add devices to say what to do.
  notSetUp?: readonly ServiceNotSetUp[];
  // The way back of Settings' Devices page, which it is the whole of.
  page?: ReactNode;
  // The group whose page this is, a category's id or the unknown one;
  // without one, the list of groups.
  group?: string;
  // Opens a group's page from the list.
  onOpenGroup?: (group: string) => void;
  // Opens Apps, which Add devices sends to when no app adds devices.
  onOpenApps?: () => void;
  // Opens an app's page in Settings, as adding a device of an app that
  // isn't running offers.
  onOpenApp?: (appId: string) => void;
  // Opens a device's detail, the overlay its tiles open, from its row.
  onOpenDevice?: (deviceId: string) => void;
  // The devices the shell already has, which the page shows until its own
  // read answers, so it never opens blank.
  known?: readonly DeviceInfo[];
  knownRooms?: Places["rooms"];
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(devicesSettingsWords);
  const editWords = devicePageWords[language].edit;
  const {
    devices,
    rooms,
    kept,
    keepChanged,
    update,
    changed,
    pressed,
    liveDevices,
    saveAttempts,
  } = useSettingsDevices(props.live, props.known, props.knownRooms);
  const addButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Editing>();
  // The plug or switch whose Show as dialog is open.
  const [showingAs, setShowingAs] = useState<string>();
  const shownAsDevice = devices?.find((device) => device.id === showingAs);
  // What drivers found and could add, which the heading says.
  const addable = useAdding(props.live);
  // The device someone is repairing.
  const [repairing, setRepairing] = useState<DeviceInfo>();
  const [adding, setAdding] = useState(props.adding ?? false);
  // The device found on the network someone is adding from this page, and
  // the last one, for where focus goes once its dialog closes.
  const [addingFound, setAddingFound] = useState<FoundDevice>();
  const lastFound = useRef<FoundDevice>(undefined);
  // The device whose update someone is about to start.
  const [updating, setUpdating] = useState<DeviceInfo>();
  // The motion sensor whose settings are open, by its id, so the dialog
  // follows it live.
  const [tuning, setTuning] = useState<string>();
  // The machine whose Running and finished settings are open, by its id.
  const [cycling, setCycling] = useState<string>();
  // What each check run from here found, by device, until the next one.
  const [results, setResults] = useState<Record<string, CheckResult>>({});
  // What a screen reader hears of an outcome: a check's, or an update's
  // that ended (never each percent).
  const [announcement, setAnnouncement] = useState("");
  // The latest of each kind of menu save.
  const saveLatest = useRef(new Map<string, symbol>());
  const now = useMinuteClock();
  const appName = (device: DeviceInfo) =>
    props.apps.find((app) => app.id === device.driver)?.name ?? null;

  const found = (id: string, result?: CheckResult) =>
    setResults(({ [id]: _, ...rest }) =>
      result ? { ...rest, [id]: result } : rest,
    );

  // What a device's menu could not do says so under the device's row and is
  // announced, as a failed check is, until the next try.
  const failed = (device: DeviceInfo, title: string, reason: string) => {
    found(device.id, { kind: "problem", title, reason });
    setAnnouncement(`${title}. ${reason}`);
  };
  const trying = (device: DeviceInfo) => {
    setAnnouncement("");
    if (results[device.id]?.kind === "problem") found(device.id);
  };

  // A newer save or live message takes precedence over a late reply.
  const saveDevice = async (
    device: DeviceInfo,
    changes: Parameters<typeof updateDevice>[1],
  ) => {
    const attempt = Symbol();
    saveAttempts.current.set(device.id, attempt);
    try {
      const response = await updateDevice(device.id, changes);
      if (saveAttempts.current.get(device.id) === attempt) changed(response);
    } finally {
      if (saveAttempts.current.get(device.id) === attempt) {
        saveAttempts.current.delete(device.id);
      }
    }
  };

  // Only the latest menu choice of its kind says that it failed.
  const saveChoice = async (
    device: DeviceInfo,
    changes:
      | { roomId: string | null }
      | { shownAs: DeviceType | null }
      | { inRoomSummaries: boolean },
  ) => {
    const attempt = Symbol();
    const kind = `${device.id}/${Object.keys(changes)[0]}`;
    saveLatest.current.set(kind, attempt);
    trying(device);
    try {
      await saveDevice(device, changes);
      return true;
    } catch (error) {
      if (saveLatest.current.get(kind) === attempt)
        failed(
          device,
          "roomId" in changes
            ? words.notMoved(device.name)
            : "inRoomSummaries" in changes
              ? changes.inRoomSummaries
                ? words.notIncluded(device.name)
                : words.notLeftOut(device.name)
              : words.notShownAs(
                  device.name,
                  shownAsTitle(language, device, changes.shownAs),
                ),
          problemReason(language, error),
        );
      return false;
    } finally {
      if (saveLatest.current.get(kind) === attempt) {
        saveLatest.current.delete(kind);
      }
    }
  };

  // Whether it shows on Home and whether its history is kept are not the
  // device's own: they say when they could not be changed.
  const attempted = (
    device: DeviceInfo,
    choice: "home" | "history",
    title: string,
    work: Promise<unknown>,
  ) => {
    const attempt = Symbol();
    const kind = `${device.id}/${choice}`;
    saveLatest.current.set(kind, attempt);
    trying(device);
    void work
      .catch((error: unknown) => {
        if (saveLatest.current.get(kind) === attempt)
          failed(device, title, problemReason(language, error));
      })
      .finally(() => {
        if (saveLatest.current.get(kind) === attempt) {
          saveLatest.current.delete(kind);
        }
      });
  };

  // An update that ended while this page was open is announced, and how
  // it ended takes the place of what a check found before.
  const firmwareStates = useRef(new Map<string, FirmwareState | null>());
  useEffect(() => {
    for (const device of devices ?? []) {
      const was = firmwareStates.current.get(device.id);
      const state = device.firmware?.state ?? null;
      firmwareStates.current.set(device.id, state);
      if (
        (was !== "updating" && was !== "waiting") ||
        state === "updating" ||
        state === "waiting"
      )
        continue;
      setResults(({ [device.id]: _, ...rest }) => rest);
      if (state === "current") {
        setAnnouncement(words.updated(device.name));
      } else if (state === "failed") {
        setAnnouncement(words.updateUnfinished(device.name));
      }
    }
  }, [devices, words]);

  const requestFirmware = async (
    device: DeviceInfo,
    hook: "check" | "update" | "stop",
  ) => {
    const before = liveDevices.current.get(device.id);
    const response = await coreDevice(`/api/devices/firmware/${hook}`, {
      method: "POST",
      json: { id: device.id },
    });
    const latest = liveDevices.current.get(device.id);
    if (latest === before) {
      changed(response);
      return response;
    }
    return latest ?? null;
  };

  // A machine's Running and finished settings: the answer is the device as
  // it now is, unless it has changed live since, which is newer.
  const saveCycleSettings = async (
    device: DeviceInfo,
    change: Record<string, number | null>,
  ) => {
    const before = liveDevices.current.get(device.id);
    const response = await coreDevice("/api/devices/cycle-settings", {
      method: "POST",
      json: { id: device.id, ...change },
    });
    if (liveDevices.current.get(device.id) === before) changed(response);
  };

  // A motion sensor's setting, sent as the tiles send theirs: the answer
  // shows it pending, unless the device has changed live since, which is
  // newer.
  const commandAttempts = useRef(new Map<string, symbol>());
  const command = async (
    device: DeviceInfo,
    capability: string,
    asked: MotionCommand,
  ) => {
    const key = `${device.id}/${capability}`;
    const attempt = Symbol();
    commandAttempts.current.set(key, attempt);
    const before = liveDevices.current.get(device.id);
    try {
      const answer = await coreJson<CapabilityInfo>("/api/devices/command", {
        method: "POST",
        json: { device: device.id, capability, command: asked },
      });
      if (
        commandAttempts.current.get(key) !== attempt ||
        liveDevices.current.get(device.id) !== before
      )
        return;
      update((current) =>
        current.map((each) =>
          each.id === device.id
            ? {
                ...each,
                capabilities: each.capabilities.map((other) =>
                  other.id === answer.id ? answer : other,
                ),
              }
            : each,
        ),
      );
    } finally {
      if (commandAttempts.current.get(key) === attempt) {
        commandAttempts.current.delete(key);
      }
    }
  };

  const check = async (device: DeviceInfo) => {
    setAnnouncement("");
    found(device.id, { kind: "checking" });
    try {
      const checked = await requestFirmware(device, "check");
      if (!checked) {
        found(device.id);
        return;
      }
      found(device.id, { kind: "checked" });
      setAnnouncement(
        checked.firmware?.state === "available" ||
          checked.firmware?.state === "failed"
          ? words.updateAvailable(device.name)
          : words.upToDate(device.name),
      );
    } catch (error) {
      const notice = firmwareProblem(
        language,
        device,
        "check",
        error,
        appName(device),
      );
      failed(device, notice.title, notice.reason);
    }
  };

  const probe = async (device: DeviceInfo) => {
    setAnnouncement("");
    found(device.id, { kind: "probing" });
    try {
      const { answeredInMs } = await coreJson<ProbeResult>(
        "/api/devices/probe",
        { method: "POST", json: { id: device.id } },
      );
      found(device.id, { kind: "probed", answeredInMs });
      setAnnouncement(
        answeredInMs === null
          ? words.didntAnswer(device.name)
          : words.connected(device.name),
      );
    } catch (error) {
      failed(
        device,
        words.connectionNotChecked(device.name),
        firmwareReason(language, error, "check", appName(device)),
      );
    }
  };

  const stop = async (device: DeviceInfo) => {
    setAnnouncement("");
    found(device.id);
    try {
      await requestFirmware(device, "stop");
      setAnnouncement(words.updateStopped(device.name));
    } catch (error) {
      const notice = firmwareProblem(
        language,
        device,
        "stop",
        error,
        appName(device),
      );
      failed(device, notice.title, notice.reason);
    }
  };

  const tuned = devices?.find((each) => each.id === tuning);
  const cycled = devices?.find((each) => each.id === cycling);
  // A category's page, or the list of categories without one.
  const groupTitle = deviceGroupTitle(language, props.group);
  const listed =
    devices && groupTitle
      ? devices.filter((device) => deviceGroupOf(device) === props.group)
      : devices;
  const isList = !groupTitle;
  // What was found on the network of this page's kind, to add right here.
  const groupFound = isList
    ? []
    : (addable?.found ?? []).filter(
        (each) => foundGroupOf(each) === props.group,
      );
  // A page with only devices found shows their card alone.
  const onlyFound = !isList && listed?.length === 0 && groupFound.length > 0;
  const appOf = (driver: string) => props.apps.find((app) => app.id === driver);
  const appNameOf = (driver: string) => appOf(driver)?.name ?? null;
  const foundWork: AddFoundWork = {
    rooms,
    devices: devices ?? [],
    found: addable?.found ?? [],
    app: appOf,
    onAdded: changed,
    onSave: async (device, changes) => {
      try {
        await saveDevice(device, changes);
        return true;
      } catch {
        return false;
      }
    },
    onOpenApp: props.onOpenApp,
    live: props.live,
    onAddRoom: (name) =>
      coreJson<Room>("/api/places/rooms/add", {
        method: "POST",
        json: { name },
      }),
  };

  // Its last device gone, what its page says until someone goes back.
  const noneLeft = isList
    ? undefined
    : words.noneLeft[props.group as DeviceGroup];

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-devices"
        title={groupTitle ?? words.devices}
        titleLang={language}
        action={
          <Button ref={addButton} onClick={() => setAdding(true)}>
            {words.addDevices}
          </Button>
        }
        page={props.page ?? null}
        hideBody={!listed}
        bare={(isList && !!devices?.length) || onlyFound}
      >
        {devices &&
          listed &&
          (isList ? (
            <DeviceGroupList
              devices={devices}
              found={addable?.found ?? []}
              now={now}
              onOpen={(group) => props.onOpenGroup?.(group)}
              focusFallback={addButton}
            />
          ) : onlyFound ? null : listed.length === 0 ? (
            // Its last device went while its page was open: the page stays
            // until someone goes back.
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              <li className="flex items-center gap-3">
                <GroupIcon group={props.group!} />
                <Row title={noneLeft?.title ?? ""} detail={noneLeft?.detail} />
              </li>
            </ul>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {listed.map((device) => {
                const button = updateButton(language, device, devices);
                const hasHistory = device.capabilities.some(
                  (capability) => historyFields[capability.kind].length > 0,
                );
                const result = results[device.id];
                const line = (
                  <>
                    <DeviceIcon device={device} />
                    <DeviceLine
                      device={device}
                      status={deviceStatus(
                        clock,
                        device,
                        firmwareStatus(
                          language,
                          device,
                          devices,
                          results[device.id],
                          now,
                        ),
                        now,
                      )}
                      detail={deviceDetail(
                        language,
                        device,
                        rooms,
                        pressed[device.id],
                      )}
                    />
                  </>
                );
                const { onOpenDevice } = props;
                return (
                  <li
                    key={device.id}
                    className="flex flex-wrap items-center gap-3"
                  >
                    {onOpenDevice ? (
                      // Its icon and line open its detail, as its tile
                      // does; its Update and its menu stay beside them.
                      <Button
                        variant="row"
                        size="row"
                        className="-ms-2.5 w-auto min-w-0 flex-1"
                        onClick={() => onOpenDevice(device.id)}
                      >
                        {line}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Button>
                    ) : (
                      line
                    )}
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
                    <DeviceMenu
                      device={device}
                      rooms={rooms}
                      result={results[device.id]}
                      kept={hasHistory ? kept[device.id] : undefined}
                      home={
                        props.home.devices && {
                          name: props.home.name,
                          on: props.home.devices.includes(device.id),
                        }
                      }
                      onHome={(on) =>
                        attempted(
                          device,
                          "home",
                          on
                            ? words.notAddedTo(device.name, props.home.name)
                            : words.notTakenOff(device.name, props.home.name),
                          on
                            ? props.home.add(device.id)
                            : props.home.remove(device.id),
                        )
                      }
                      onKeep={() =>
                        attempted(
                          device,
                          "history",
                          words.historyNotKept(device.name),
                          keepHistory(device.id, true).then(() =>
                            keepChanged(device.id, true),
                          ),
                        )
                      }
                      onRoomSummaries={(inRoomSummaries) =>
                        void saveChoice(device, { inRoomSummaries })
                      }
                      onEdit={(action) => setEditing({ action, device })}
                      onRoom={(roomId) => void saveChoice(device, { roomId })}
                      onShowAs={(shownAs) =>
                        void saveChoice(device, { shownAs })
                      }
                      onShowAsDialog={() => setShowingAs(device.id)}
                      onMotion={() => setTuning(device.id)}
                      onCycle={() => setCycling(device.id)}
                      onCheck={() => void check(device)}
                      onProbe={() => void probe(device)}
                      onStop={() => void stop(device)}
                      onRepair={() => setRepairing(device)}
                    />
                    {result?.kind === "problem" && (
                      <Problem
                        title={result.title}
                        announce={false}
                        className="basis-full"
                      >
                        {result.reason}
                      </Problem>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}
        <p role="status" className="sr-only">
          {announcement}
        </p>
        <UpdateDialog
          device={updating}
          appName={updating ? appName(updating) : null}
          onClose={() => setUpdating(undefined)}
          // The newest action leads the line, not an earlier check.
          onUpdate={async (device) => {
            await requestFirmware(device, "update");
            found(device.id);
          }}
        />
        <MotionSettings
          device={tuned}
          appName={tuned ? appName(tuned) : null}
          onClose={() => setTuning(undefined)}
          onCommand={command}
        />
        <CycleSettingsDialog
          device={cycled}
          onClose={() => setCycling(undefined)}
          onSave={async (device, change) => {
            await saveCycleSettings(device, change);
          }}
        />
        <RepairDevice
          device={repairing}
          devices={devices}
          appName={repairing ? appName(repairing) : null}
          onClose={() => setRepairing(undefined)}
          // The device's live updates bring its state, which a reply that
          // arrives later must not undo.
          onRepaired={(device) => setAnnouncement(words.repaired(device.name))}
        />
        <ShowAsDialog
          device={shownAsDevice}
          roomName={
            shownAsDevice ? roomName(rooms, shownAsDevice.roomId) : null
          }
          onShowAs={(device, shownAs) => saveChoice(device, { shownAs })}
          onName={(device, name) =>
            void saveDevice(device, { name }).catch((error: unknown) =>
              failed(
                device,
                editWords.notRenamed(device.name),
                problemReason(language, error),
              ),
            )
          }
          onClose={() => setShowingAs(undefined)}
        />
        <EditDevice
          editing={editing}
          appName={editing ? appName(editing.device) : null}
          onClose={() => setEditing(undefined)}
          onChanged={changed}
          onRemoved={(id) =>
            update((current) => current.filter((each) => each.id !== id))
          }
          onForgotten={(id) => keepChanged(id, false)}
        />
        <AddDevices
          open={adding}
          onOpenChange={setAdding}
          devices={devices ?? []}
          rooms={rooms}
          apps={props.apps}
          appsStatus={props.appsStatus}
          adding={addable}
          notSetUp={props.notSetUp}
          live={props.live}
          onChanged={changed}
          onRemoved={(id) =>
            update((current) => current.filter((each) => each.id !== id))
          }
          onOpenApps={props.onOpenApps}
        />
      </Section>
      <AddFoundDialog
        found={addingFound}
        work={foundWork}
        onClose={() => setAddingFound(undefined)}
        onCloseFocus={() =>
          focusAfterAdding(lastFound.current, addButton.current)
        }
      />
      <FoundDevicesSection
        found={groupFound}
        appName={appNameOf}
        onAdd={(found) => {
          lastFound.current = found;
          setAddingFound(found);
        }}
      />
    </div>
  );
}

// A group's icon, alone in its 32 px place, for its page's quiet row.
function GroupIcon(props: { group: string }) {
  const Icon =
    props.group === unknownGroup
      ? Radio
      : (categoryLooks[props.group as keyof typeof categoryLooks]?.icon ??
        Radio);
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center"
    >
      <Icon className="size-4" />
    </span>
  );
}
