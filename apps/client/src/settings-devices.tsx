import {
  type AppInfo,
  type DeviceInfo,
  type FirmwareState,
  type FoundDevice,
  type Places,
  type Room,
} from "@meetsanctum/app-sdk";
import {
  Button,
  type LiveFeed,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { ChevronRight, Radio } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AddDevices } from "./add-devices";
import { AddFoundDialog, type AddFoundWork } from "./add-found-dialog";
import { categoryLooks } from "./category-looks";
import { Row, Section } from "./components";
import { coreDevice } from "./core-devices";
import { coreJson } from "./core-fetch";
import {
  firmwareStatus,
  updateButton,
  UpdateDialog,
  useMinuteClock,
} from "./device-firmware";
import {
  deviceGroupOf,
  deviceGroupTitle,
  foundGroupOf,
  unknownGroup,
  type DeviceGroup,
} from "./device-groups";
import { deviceDetail, DeviceLine, deviceStatus } from "./device-line";
import { devicesSettingsWords } from "./devices-settings-words";
import { driverFilterTitle, matchesDriverFilter } from "./driver-devices";
import { useAdding } from "./found-devices";
import { DeviceIcon, updateDevice } from "./device-parts";
import type { InstalledAppsStatus } from "./installed-apps";
import { useSettingsDevices } from "./settings-devices-data";
import { DeviceGroupList } from "./settings-device-groups";
import {
  focusAfterAdding,
  FoundDevicesSection,
} from "./settings-found-devices";
import type { ServiceNotSetUp } from "./system-status";

// Settings → Devices, where the household manages its hardware: first a
// list of the categories the home has devices in (settings-device-groups),
// then a page for each with its devices and their rooms, for every client,
// a shared one too, to add devices. A device's row opens its detail over
// the page on its Settings, where it is renamed, moved, removed and the
// rest (device-settings.tsx); its Update stays beside it, and its line says
// how an update goes (device-firmware.tsx). A remote's press shows on its
// line for a few seconds, so pressing it shows that Sanctum hears it. A
// device on a
// battery says its charge on its line; one gone quiet or low leads it, in
// red with a sign, unless an update or a check has something to say, as
// Maintenance says it (maintenance.ts).

export function DevicesSection(props: {
  apps: AppInfo[];
  appsStatus?: InstalledAppsStatus;
  live: LiveFeed;
  // Opens with Add devices, as the dashboard's setup does.
  adding?: boolean;
  // The services the home never set up, for Add devices to say what to do.
  notSetUp?: readonly ServiceNotSetUp[];
  // The way back of Settings' Devices page, which it is the whole of.
  page?: ReactNode;
  // The group whose page this is, a category's id or the unknown one;
  // without one, the list of groups.
  group?: string;
  driver?: string;
  driverFilter?: string;
  // Opens a group's page from the list.
  onOpenGroup?: (group: string) => void;
  // Opens Apps, which Add devices sends to when no app adds devices.
  onOpenApps?: () => void;
  // Opens an app's page in Settings, as adding a device of an app that
  // isn't running offers.
  onOpenApp?: (appId: string) => void;
  // Opens a device's detail on its Settings, the overlay its tiles open,
  // from its row.
  onOpenDevice?: (deviceId: string) => void;
  // The devices the shell already has, which the page shows until its own
  // read answers, so it never opens blank.
  known?: readonly DeviceInfo[];
  knownRooms?: Places["rooms"];
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(devicesSettingsWords);
  const {
    devices,
    rooms,
    update,
    changed,
    pressed,
    liveDevices,
    saveAttempts,
  } = useSettingsDevices(props.live, props.known, props.knownRooms);
  const addButton = useRef<HTMLButtonElement>(null);
  // What drivers found and could add, which the heading says.
  const addable = useAdding(props.live);
  const [adding, setAdding] = useState(props.adding ?? false);
  // The device found on the network someone is adding from this page, and
  // the last one, for where focus goes once its dialog closes.
  const [addingFound, setAddingFound] = useState<FoundDevice>();
  const lastFound = useRef<FoundDevice>(undefined);
  // The device whose update someone is about to start.
  const [updating, setUpdating] = useState<DeviceInfo>();
  // What a screen reader hears of an update that ended (never each
  // percent).
  const [announcement, setAnnouncement] = useState("");
  const now = useMinuteClock();
  const appName = (device: DeviceInfo) =>
    props.apps.find((app) => app.id === device.driver)?.name ?? null;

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

  // An update that ended while this page was open is announced.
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
      if (state === "current") {
        setAnnouncement(words.updated(device.name));
      } else if (state === "failed") {
        setAnnouncement(words.updateUnfinished(device.name));
      }
    }
  }, [devices, words]);

  const requestUpdate = async (device: DeviceInfo) => {
    const before = liveDevices.current.get(device.id);
    const response = await coreDevice("/api/devices/firmware/update", {
      method: "POST",
      json: { id: device.id },
    });
    if (liveDevices.current.get(device.id) === before) changed(response);
  };

  // A category's page, or the list of categories without one.
  const groupTitle = deviceGroupTitle(language, props.group);
  const driver = props.driver;
  const listed = driver
    ? devices?.filter(
        (device) =>
          device.driver === driver &&
          matchesDriverFilter(device, props.driverFilter, now, {
            homeHasRooms: rooms.length > 0,
            app: props.apps.find((app) => app.id === device.driver),
          }),
      )
    : devices && groupTitle
      ? devices.filter((device) => deviceGroupOf(device) === props.group)
      : devices;
  const isList = !groupTitle && !driver;
  // What was found on the network of this page's kind, to add right here.
  const groupFound =
    isList || driver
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
  const noneLeft =
    isList || driver ? undefined : words.noneLeft[props.group as DeviceGroup];

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-devices"
        title={
          driver
            ? [
                appNameOf(driver),
                driverFilterTitle(language, props.driverFilter) ??
                  words.devices,
              ]
                .filter(Boolean)
                .join(" · ")
            : (groupTitle ?? words.devices)
        }
        titleLang={language}
        action={
          !driver && (
            <Button ref={addButton} onClick={() => setAdding(true)}>
              {words.addDevices}
            </Button>
          )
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
          ) : onlyFound ? null : driver && listed.length === 0 ? (
            <p>{words.noDevices}</p>
          ) : listed.length === 0 ? (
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
                          undefined,
                          now,
                        ),
                        now,
                      )}
                      detail={[
                        props.driverFilter === "firmware"
                          ? device.firmware?.version
                          : null,
                        deviceDetail(
                          language,
                          device,
                          rooms,
                          pressed[device.id],
                        ),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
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
                      // does; its Update stays beside them.
                      <Button
                        variant="row"
                        size="row"
                        className="-ms-2.5 min-w-0 flex-1"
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
          onUpdate={requestUpdate}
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
