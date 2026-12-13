import {
  deviceTypes,
  onBattery,
  type AppInfo,
  type DeviceInfo,
  type DeviceType,
} from "@meetsanctum/app-sdk";
import { Button, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import {
  BatteryMedium,
  ChevronRight,
  CircleAlert,
  Cpu,
  Download,
  Plus,
  Radio,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { lazyPage } from "./lazy-page";
import { AppIcon } from "./app-icon";
import { AppNotice } from "./app-state";
import { appsWords } from "./apps-words";
import { driverAnswersBy } from "./attention";
import { useMinuteClock } from "./device-firmware";
import { DeviceIcon } from "./device-parts";
import { devicesSettingsWords } from "./devices-settings-words";
import { driverWords, matchesDriverFilter } from "./driver-devices";
import { canAdd, useAdding } from "./found-devices";
import type { Devices } from "./use-devices";
import { ZigbeeAdapter } from "./zigbee-adapter";

const { Page: AddDevices } = lazyPage(() =>
  import("./add-devices").then((m) => m.AddDevices),
);

function Notice({
  icon: Icon,
  title,
  detail,
  onOpen,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  onOpen: () => void;
}) {
  return (
    <div className="rounded-lg bg-card/80 p-2">
      <Button variant="row" size="row" onClick={onOpen}>
        <Icon aria-hidden="true" className="size-5" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm font-medium">
          {title}
          {detail && (
            <span className="font-normal text-muted-foreground">{detail}</span>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="text-muted-foreground" />
      </Button>
    </div>
  );
}

export function DriverHome(props: {
  app: AppInfo;
  icon: NonNullable<AppInfo["icon"]>;
  join: boolean;
  find: boolean;
  summary: string;
  live: LiveFeed;
  home: Pick<Devices, "devices" | "places" | "loaded" | "apply">;
  openDevices: (filter?: string) => void;
  openSettings: () => void;
  openStatus: () => void;
}) {
  const { app, home, live, openDevices } = props;
  const { language, words } = useWords(driverWords);
  const labels = useWords(devicesSettingsWords).words;
  const show = useWords(appsWords).words.showDevices;
  const devices = home.devices.filter((d) => d.driver === app.id);
  const now = useDriverAttentionClock(app, devices);
  const context = {
    homeHasRooms: (home.places?.rooms.length ?? 0) > 0,
    app,
  };
  const count = devices.length;
  const rooms = new Set(devices.flatMap((d) => (d.roomId ? [d.roomId] : [])))
    .size;
  const adding = useAdding(live);
  const [direct, setDirect] = useState<{
    kind: "found" | "join";
    driver: string;
    name: string;
  }>();
  const { join } = props;
  const zigbee = app.requests.some((r) => r.id === "services:zigbee2mqtt");
  const found =
    adding?.found?.filter((d) => d.driver === app.id && canAdd(d)).length ?? 0;
  const canJoin = adding?.drivers?.includes(app.id);
  const canFind = adding?.finders?.includes(app.id);
  const canStart = app.state === "running" && (canJoin || canFind);
  const start = () =>
    setDirect({
      kind: canJoin ? "join" : "found",
      driver: app.id,
      name: app.name,
    });
  const online = devices.filter((d) => d.availability === "online").length;
  const attention = devices.filter((d) =>
    matchesDriverFilter(d, "attention", now, context),
  );
  const updates = devices.filter((d) =>
    matchesDriverFilter(d, "updates", now, context),
  ).length;
  const batteries = devices.filter(onBattery);
  const charge = batteries.flatMap((d) =>
    d.battery === null ? [] : [d.battery],
  );
  const versions = new Set(
    devices.flatMap((d) => (d.firmware?.version ? [d.firmware.version] : [])),
  );
  const counts = new Map<DeviceType, number>();
  for (const device of devices)
    counts.set(device.type, (counts.get(device.type) ?? 0) + 1);
  const types = deviceTypes
    .filter((t) => counts.has(t.id))
    .sort((a, b) => counts.get(b.id)! - counts.get(a.id)!);
  const connection =
    app.state !== "running" ||
    zigbee ||
    devices.every((d) => d.availability === "unknown")
      ? undefined
      : count === 1 && online
        ? words.oneConnected
        : words.connected(online, count);
  return (
    <div
      lang={language}
      className="flex grow flex-col-reverse justify-between gap-8 sm:-my-6 sm:min-h-0 sm:flex-row sm:items-end sm:px-10"
    >
      <div className="flex min-w-0 flex-col items-start gap-1 sm:-mx-1 sm:max-h-full sm:overflow-y-auto sm:p-1 sm:pb-16 sm:[scrollbar-width:none]">
        <h1 className="m-0 text-[34px] leading-10 font-medium tracking-[-0.01em] sm:text-[44px] sm:leading-[52px]">
          {app.name}
        </h1>
        {home.loaded && (
          <p className="m-0 text-[17px] leading-6">
            {count
              ? [labels.deviceCount(count), rooms ? words.rooms(rooms) : null]
                  .filter(Boolean)
                  .join(" ")
              : labels.noDevices}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {(join || props.find) && (
            <Button disabled={!canStart} onClick={start}>
              <Plus aria-hidden="true" />
              {found && count > 0 ? words.review : labels.addDevices}
            </Button>
          )}
          {!!count && (
            <Button variant="outline" onClick={() => openDevices()}>
              {show}
            </Button>
          )}
        </div>
      </div>
      <div className="flex w-full min-w-0 flex-col gap-3 sm:max-h-full sm:w-96 sm:max-w-[55%] sm:shrink-0 sm:self-center sm:overflow-y-auto sm:py-16 sm:[scrollbar-width:none]">
        <AppNotice
          app={app}
          permissionsAre="settings"
          deviceCount={count}
          openSettings={props.openSettings}
          openStatus={props.openStatus}
        />
        {zigbee && <ZigbeeAdapter live={live} state={app.state} />}
        {attention.length > 0 && (
          <Notice
            icon={CircleAlert}
            title={labels.needAttention(attention.length)}
            detail={
              attention.length === 1
                ? (attention[0]!.problem?.words ?? attention[0]!.name)
                : undefined
            }
            onOpen={() => openDevices("attention")}
          />
        )}
        {home.loaded && (
          <section className="flex flex-col gap-4 rounded-lg bg-card/80 p-6">
            <div className="flex items-center gap-3">
              <AppIcon
                appId={app.id}
                icon={props.icon}
                className="size-11 [&_svg]:size-6"
              />
              <div>
                <h2 className="m-0 text-[17px] leading-6 font-medium">
                  {!count ? words.setup : zigbee ? words.network : app.name}
                </h2>
                {!!count && connection && (
                  <p className="m-0 text-sm text-muted-foreground">
                    {connection}
                  </p>
                )}
              </div>
            </div>
            {!count ? (
              <div className="flex flex-col gap-2 text-[17px] leading-6">
                {props.summary && <p className="m-0">{props.summary}</p>}
                <p className="m-0">{join ? words.join : words.find}</p>
              </div>
            ) : (
              <div className="-mx-2.5 flex flex-col text-[15px]">
                {types.map(({ id }) => (
                  <Button
                    key={id}
                    variant="row"
                    size="row"
                    onClick={() => openDevices(id)}
                  >
                    <DeviceIcon type={id} bare />
                    <span className="min-w-0 flex-1">{words.type(id)}</span>
                    <span>{counts.get(id)}</span>
                    <ChevronRight
                      aria-hidden="true"
                      className="text-muted-foreground"
                    />
                  </Button>
                ))}
              </div>
            )}
          </section>
        )}
        {found > 0 && canStart && (
          <Notice icon={Radio} title={words.found(found)} onOpen={start} />
        )}
        {updates > 0 && (
          <Notice
            icon={Download}
            title={words.updateNotice}
            detail={labels.updates(updates)}
            onOpen={() => openDevices("updates")}
          />
        )}
        {batteries.length > 0 && (
          <Notice
            icon={BatteryMedium}
            title={words.batteries(batteries.length)}
            detail={
              charge.length ? words.lowest(Math.min(...charge)) : undefined
            }
            onOpen={() => openDevices("battery")}
          />
        )}
        {!zigbee && versions.size > 0 && (
          <Notice
            icon={Cpu}
            title={words.firmware}
            detail={words.versions(versions.size)}
            onOpen={() => openDevices("firmware")}
          />
        )}
      </div>
      {direct && (
        <Suspense fallback={null}>
          <AddDevices
            open
            direct={direct}
            adding={adding}
            apps={[app]}
            devices={home.devices}
            rooms={home.places?.rooms ?? []}
            live={live}
            onOpenChange={(value) => {
              if (!value) setDirect(undefined);
            }}
            onChanged={(device) =>
              home.apply({ type: "device", id: device.id, device })
            }
            onRemoved={(id) => home.apply({ type: "device", id, device: null })}
          />
        </Suspense>
      )}
    </div>
  );
}

function useDriverAttentionClock(app: AppInfo, devices: readonly DeviceInfo[]) {
  useMinuteClock(
    devices.some((d) => onBattery(d) && d.availability === "unknown"),
  );
  const [, refresh] = useState(0);
  const answerBy = devices.some((d) => d.availability === "offline")
    ? driverAnswersBy(app)
    : 0;
  useEffect(() => {
    const remaining = answerBy - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => refresh((n) => n + 1), remaining);
    return () => clearTimeout(timer);
  }, [answerBy]);
  return Date.now();
}
