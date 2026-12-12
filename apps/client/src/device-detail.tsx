import type {
  CapabilityKind,
  DeviceInfo,
  LightFeatures,
  MediaCommand,
  ThermostatCommand,
} from "@meetsanctum/app-sdk";
import { deviceCategoryTitle, registerPermission } from "@meetsanctum/app-sdk";
import {
  contactIcon,
  deviceKindsOf,
  LightControls,
  Problem,
  SwipePages,
  type LiveFeed,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  Blocks,
  Flame,
  Footprints,
  Play,
  Settings as Gear,
  Sun,
  Thermometer,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";

import { activityPage } from "./activity/device-page";
import { AppNotice, isShown, WhileNotRunning } from "./app-state";
import type { HostedApp } from "./apps";
import { useArtwork } from "./artwork";
import { contactPageName } from "./contact";
import { DeviceFrame } from "./frames/device-frame";
import { isMedia, mediaText, playersTogether } from "./media";
import { mediaHistoryPage } from "./media-history";
import {
  MediaPlaying,
  MediaRemote,
  missingArtworkTint,
  RemoteIcon,
} from "./media-detail";
import { ContactPage } from "./contact-detail";
import type { OnHome } from "./dashboards";
import { useMinuteClock } from "./device-firmware";
import { historyPage, partsHistoryPage } from "./device-history";
import { HistoryKeptProvider, useFollowHistoryKept } from "./history-kept";
import {
  devicePageWords,
  finishedText,
  updatedText,
} from "./device-page-words";
import { DeviceSettings } from "./device-settings";
import { primaryKindOf } from "./device-tile-sections";
import { isSwitchable, tileKey } from "./device-tiles";
import { MotionPage } from "./motion-detail";
import { OnHomeButton, type HomeFailure } from "./on-home-button";
import { Overlay } from "./overlay";
import { EnergyPart } from "./energy-history";
import { meterOf, powerUseText } from "./power-use";
import { SensorDetail } from "./sensor-detail";
import { SwitchControls } from "./always-on-power";
import { doingOf, isThermostat } from "./thermostat";
import { ThermostatPage } from "./thermostat-detail";
import { thermostatWords } from "./thermostat-words";
import { seenText } from "./linked-devices-words";
import type { Devices } from "./use-devices";
import { solidCarbon, type VeilTint } from "./veil";

// A device's detail, opened from any of its tiles: an overlay, with the
// controls straight on its glass and no card. Its name, room and status sit
// in the header with Done, and opposite Done, Add to Home, which says On
// Home while it is. Its pages are the device's, in one order whichever
// tile opened it: its light's or switch's controls, or for what must stay
// on, as a fridge, its page that asks before turning it off
// (always-on-power.tsx), a thermostat's own
// page with its dial (thermostat-detail.tsx), a media player's
// Playing and, with power, its Remote (media-detail.tsx), its Motion
// (motion-detail.tsx), its Contact (contact-detail.tsx), its Readings and
// their history, with a thermostat's heating (sensor-detail.tsx), the pages apps add for its kinds, each
// drawn by its app in the app's scope, such as Moods' Presses, its light's
// or switch's History (device-history.tsx) or a media player's
// (media-history.tsx), its Activity: who did what to it
// (activity/device-page.tsx), and last its Settings (device-settings.tsx).
// It opens on the page of the tile it was opened from, so a room's tile for
// the whole device opens it on the first, and its readings' tile under
// Environment on Readings; its row in Settings → Devices opens it on
// Settings, and so does Change in Settings on Readings, in place. A device's further
// light or switch has a tile of its own, whose detail has that one's
// controls and History in place of the first's. Commands go through core
// Devices as the tiles' do, so a failure shows here and on its tile. Done,
// Escape and a click around the controls close it, and so does the
// connection's veil, as it closes the sidebar. It is the same on every
// device: lights and switches are household things. A device with nothing
// to switch says in its header when it last said something, since sensors
// on a battery say little, and a thermostat what it is doing. For a device Sanctum cannot use, Activity is the
// only page unless its driver adds one.

type Motion = Extract<DeviceInfo["capabilities"][number], { kind: "motion" }>;
type Contact = Extract<DeviceInfo["capabilities"][number], { kind: "contact" }>;

// The page a tile of each kind opens the detail on: its own.
const pageOf: Partial<Record<CapabilityKind, string>> = {
  motion: "motion",
  contact: "contact",
  sensor: "readings",
  thermostat: "thermostat",
  media: "playing",
};

// What a switch has: on and off, which its controls show as one button.
const switchFeatures: LightFeatures = {
  brightness: false,
  colorTemperature: null,
  color: false,
};

// The pages apps add to the detail of a device of these kinds, in the
// order of the apps, each with the device as its app may see it, and a
// driver's pages on its own devices, with all of each.
export function devicePages(apps: readonly HostedApp[], device: DeviceInfo) {
  const kinds = new Set(device.capabilities.map((each) => each.kind));
  return apps.flatMap((app) => {
    if (!isShown(app.info)) return [];
    const isDriver = device.driver === app.info.id;
    const reads = deviceKindsOf(app.info.permissions).reads;
    const seen =
      isDriver && app.info.permissions.includes(registerPermission)
        ? device
        : {
            ...device,
            capabilities: device.capabilities.filter((each) =>
              reads.has(each.kind),
            ),
          };
    return app.info.provides.devicePages
      .filter((page) =>
        page.devices === "own"
          ? isDriver
          : page.kinds.some((kind) => kinds.has(kind)),
      )
      .map((page) => ({ ...page, app, device: seen }));
  });
}

// The detail's pages that are read rather than pressed: what a device
// reads and has done, the pages apps add, and its Settings.
const readOnSolid = new Set([
  "apps",
  "readings",
  "motion",
  "contact",
  "history",
  "activity",
  "settings",
]);

export function DeviceDetail(props: {
  container: HTMLElement | null;
  /** The tile it shows, kept while it closes. */
  tileKey: string | null;
  /** A room's tile opens on the device's first page. */
  openFirstPage?: boolean;
  /** A row in Settings → Devices opens it on its Settings. */
  openPage?: "settings";
  open: boolean;
  /** Whether the overlay is still over the window, including its exit fade. */
  isCovering: boolean;
  devices: Devices;
  /** The apps whose pages a device's detail may show. */
  apps: readonly HostedApp[];
  live: LiveFeed;
  /** What is on Home, which its header changes. */
  home: OnHome;
  onClose: () => void;
  /** Whether the home is away, as while it updates, which its apps' pages wait out. */
  isAway?: boolean;
  /** Says it has come over the window, or has gone. */
  onCovering: (covering: boolean) => void;
  /** Opens the home's Activity, showing this device's. */
  onShowActivity: (device: string) => void;
  /** Opens an app's settings, for an app's page while the app isn't running. */
  onOpenAppSettings: (app: string) => void;
  onOpenStatus: () => void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(devicePageWords);
  const { devices, onClose } = props;
  const now = new Date(useMinuteClock());
  const tile = devices.tiles.find((each) => each.key === props.tileKey);
  const device = devices.devices.find((each) => each.id === tile?.deviceId);
  const capability = device?.capabilities.find(
    (each) => each.id === tile?.capabilityId,
  );
  // A device Sanctum cannot use, whose tile stands for the device itself.
  const unknown = tile?.kind === "unknown" ? device : undefined;
  const hasDetail = capability !== undefined || unknown !== undefined;
  // The light or switch whose tile opened it, or the one on the room's tile.
  const controls = device?.capabilities.filter(isSwitchable) ?? [];
  const primaryKind = device && primaryKindOf(device.type);
  const control =
    capability && isSwitchable(capability)
      ? capability
      : (controls.find((each) => each.kind === primaryKind) ?? controls[0]);
  const controlTile =
    device &&
    control &&
    devices.tiles.find((each) => each.key === tileKey(device.id, control.id));
  // What a plug that measures draws, after On; a device with more than one
  // switch measures them together, so none of them says it. A meter alone
  // says it as its status.
  const powerUse =
    device && controls.length <= 1
      ? powerUseText(
          language,
          device,
          control ? control.state?.on === true : true,
        )
      : undefined;
  // The motion or contact whose tile opened it, or the device's first.
  const motion =
    capability?.kind === "motion"
      ? capability
      : device?.capabilities.find(
          (each): each is Motion => each.kind === "motion",
        );
  const contact =
    capability?.kind === "contact"
      ? capability
      : device?.capabilities.find(
          (each): each is Contact => each.kind === "contact",
        );
  // The media player whose tile opened it, or the device's first.
  const openedPlayer = capability?.kind === "media" ? capability : undefined;
  const player = openedPlayer ?? device?.capabilities.find(isMedia);
  const playerTile =
    device &&
    player &&
    devices.tiles.find((each) => each.key === tileKey(device.id, player.id));
  const contactShownAs =
    device?.shownAs === "door" || device?.shownAs === "window"
      ? device.shownAs
      : undefined;
  // The thermostat whose tile opened it, or the device's first.
  const thermostat =
    capability?.kind === "thermostat"
      ? capability
      : device?.capabilities.find(isThermostat);
  const thermostatTile =
    device &&
    thermostat &&
    devices.tiles.find(
      (each) => each.key === tileKey(device.id, thermostat.id),
    );
  // A thermostat's heating shows over its temperature, which for a valve
  // with no sensor is its own.
  const hasReadings = device?.capabilities.some(
    (each) => each.kind === "sensor" || each.kind === "thermostat",
  );
  const pages = device && hasDetail ? devicePages(props.apps, device) : [];
  // Whether its history is kept, which its pages that show it follow.
  const historyKept = useFollowHistoryKept(props.live, device?.id);
  const buttonPage =
    !props.openFirstPage && capability?.kind === "button"
      ? (pages.find((page) => page.kinds.includes("button")) ??
        pages.find((page) => page.devices === "own"))
      : undefined;
  // What a plug that counts its energy used, after its own History, where
  // it has one switch to have measured, or as the History of a meter alone.
  const meter = device && controls.length <= 1 ? meterOf(device) : undefined;
  const energy = device && meter?.features.energy && (
    <EnergyPart
      key={`${device.id}/${meter.id}`}
      device={device}
      meter={meter}
    />
  );
  const history =
    device && control && !openedPlayer
      ? historyPage(language, device, control, energy)
      : device && player
        ? mediaHistoryPage(language, device, player)
        : energy
          ? partsHistoryPage(language, energy)
          : null;
  const activity =
    device && hasDetail
      ? activityPage(language, device, {
          where: "device",
          apps: props.apps.map((app) => app.info),
          rooms: (id) =>
            devices.places?.rooms.find((room) => room.id === id)?.name ?? null,
          live: props.live,
          onShowAll: props.onShowActivity,
        })
      : null;
  // Its Settings, last, for every device.
  const settings =
    device && hasDetail
      ? {
          id: "settings",
          label: words.pages.settings,
          labelLang: language,
          icon: Gear,
          content: (
            <DeviceSettings
              key={device.id}
              device={device}
              devices={devices.devices}
              rooms={devices.places?.rooms ?? []}
              appName={
                props.apps.find((app) => app.info.id === device.driver)?.info
                  .name ?? null
              }
              onChanged={(changed) =>
                devices.apply({
                  type: "device",
                  id: changed.id,
                  device: changed,
                })
              }
              onRemoved={(id) =>
                devices.apply({ type: "device", id, device: null })
              }
            />
          ),
        }
      : null;
  // A device removed meanwhile closes its detail.
  const gone = props.open && devices.places !== undefined && !hasDetail;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  const name = openedPlayer
    ? ((props.openFirstPage ? device?.name : tile?.name) ?? "")
    : (controlTile?.name ?? device?.name ?? "");
  const room = devices.places?.rooms.find((each) => each.id === tile?.roomId);
  const status =
    device?.availability === "offline"
      ? words.offlineSeen(seenText(clock, device.lastSeenAt, now, language))
      : openedPlayer
        ? mediaText(language, openedPlayer)
        : thermostat?.state && !controlTile
          ? thermostatWords[language][doingOf(thermostat.state)]
          : controlTile?.finishedAt
            ? finishedText(clock, controlTile.finishedAt, now)
            : controlTile
              ? controlTile.status
              : !control && !hasReadings && !motion && !contact && powerUse
                ? powerUse
                : (motion || contact || hasReadings) && device?.lastSeenAt
                  ? updatedText(clock, device.lastSeenAt, now)
                  : tile?.status;
  // The pages apps add, as one page of the detail.
  const fromApps =
    pages.length > 0
      ? [
          {
            id: "apps",
            label:
              pages.length === 1
                ? words.pages.fromApp(pages[0]!.title, pages[0]!.app.info.name)
                : words.pages.fromApps,
            labelLang: language,
            icon: Blocks,
            content: (
              <AppPages
                pages={pages}
                initialPage={buttonPage === pages[0] ? undefined : buttonPage}
                openSettings={props.onOpenAppSettings}
                openStatus={props.onOpenStatus}
                household={devices.places?.home}
                isAway={props.isAway ?? false}
                onEscape={onClose}
              />
            ),
          },
        ]
      : [];
  // The picture of what it plays, and its colour on the veil, while
  // something does.
  const isMediaActive = Boolean(
    (props.open || props.isCovering) &&
    player?.state &&
    player.state.on !== false &&
    player.state.activity !== "idle",
  );
  const artworkHash = isMediaActive ? player?.state?.media?.artwork : null;
  const found = useArtwork(artworkHash);
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
  const artwork =
    found !== "missing" && found?.url !== failedArtworkUrl ? found : null;
  const isArtworkMissing =
    isMediaActive && !artwork && (!artworkHash || found !== null);
  const mediaProps = player &&
    device &&
    playerTile && {
      name: playerTile.name,
      device,
      capability: player,
      disabled: playerTile.disabled,
      failures: playerTile.failures,
      onCommand: (command: MediaCommand, onFailure?: () => void) =>
        void devices
          .command(playerTile, command, onFailure)
          .catch(() => undefined),
    };
  const unit = devices.places?.home.temperatureUnit ?? "celsius";
  // The other players sharing its stream, by the names their tiles show,
  // which its header names, since pausing it pauses them too.
  const sharing =
    device && player
      ? playersTogether(devices.devices, device, player).flatMap(
          ({ device: each, capability }) => {
            const shown = devices.tiles.find(
              (tile) => tile.key === tileKey(each.id, capability.id),
            );
            return shown && shown.key !== playerTile?.key ? [shown.name] : [];
          },
        )
      : [];
  sharing.sort((a, b) => a.localeCompare(b, language));
  const playingTint: VeilTint | null = artwork?.field
    ? { kind: "field", value: artwork.field }
    : isArtworkMissing
      ? { kind: "colour", value: missingArtworkTint }
      : null;
  const detailKey = `${props.openPage ?? (props.openFirstPage ? "room" : "part")}/${tile?.key}`;
  // A page a link on another asks to show, as Readings' Change in
  // Settings shows Settings, for the detail it was asked in.
  const [showing, setShowing] = useState<{
    detailKey: string;
    show: { id: string };
  } | null>(null);
  const show = showing?.detailKey === detailKey ? showing.show : undefined;
  // Every page after its controls'.
  const after = device
    ? [
        ...(thermostat && thermostatTile
          ? [
              {
                id: "thermostat",
                label: words.pages.thermostat,
                labelLang: language,
                icon: Flame,
                content: (
                  <ThermostatPage
                    key={`${device.id}/${thermostat.id}`}
                    name={thermostatTile.name}
                    capability={thermostat}
                    disabled={thermostatTile.disabled}
                    unit={unit}
                    onCommand={(
                      command: ThermostatCommand,
                      onFailure?: () => void,
                    ) =>
                      void devices
                        .command(thermostatTile, command, onFailure)
                        .catch(() => undefined)
                    }
                  />
                ),
              },
            ]
          : []),
        ...(mediaProps
          ? [
              {
                id: "playing",
                label: words.pages.playing,
                labelLang: language,
                icon: Play,
                content: (
                  <MediaPlaying
                    key={`${device.id}/playing`}
                    {...mediaProps}
                    artwork={artwork?.url ?? null}
                    isArtworkMissing={isArtworkMissing}
                    onArtworkError={setFailedArtworkUrl}
                  />
                ),
              },
              // A player with power has a Remote, with its power alone.
              ...(mediaProps.capability.features.power
                ? [
                    {
                      id: "remote",
                      label: words.pages.remote,
                      labelLang: language,
                      icon: RemoteIcon,
                      content: <MediaRemote {...mediaProps} />,
                    },
                  ]
                : []),
            ]
          : []),
        ...(motion
          ? [
              {
                id: "motion",
                label: words.pages.motion,
                labelLang: language,
                icon: Footprints,
                content: (
                  <MotionPage
                    key={`${device.id}/${motion.id}`}
                    device={device}
                    capability={motion}
                  />
                ),
              },
            ]
          : []),
        ...(contact
          ? [
              {
                id: "contact",
                // Named for what the household shows it as.
                label: contactPageName(language, contactShownAs),
                labelLang: language,
                icon: contactIcon(contactShownAs, false),
                content: (
                  <ContactPage
                    key={`${device.id}/${contact.id}`}
                    device={device}
                    capability={contact}
                  />
                ),
              },
            ]
          : []),
        ...(hasReadings
          ? [
              {
                id: "readings",
                label: words.pages.readings,
                labelLang: language,
                // The light level's sun for a sensor that reads only it, as
                // its tile has.
                icon: device.capabilities.every(
                  (each) =>
                    (each.kind !== "sensor" && each.kind !== "thermostat") ||
                    (each.kind === "sensor" &&
                      each.features.measures === "illuminance"),
                )
                  ? Sun
                  : Thermometer,
                content: (
                  <SensorDetail
                    key={`${device.id}/${thermostat?.id ?? ""}`}
                    device={device}
                    thermostat={thermostat}
                    unit={unit}
                    // The Motion or Contact page has its battery.
                    battery={!motion && !contact}
                    leftOut={
                      device.inRoomSummaries === false
                        ? {
                            place:
                              room?.name ??
                              deviceCategoryTitle(language, "environment"),
                            onChange: () =>
                              setShowing({
                                detailKey,
                                show: { id: "settings" },
                              }),
                          }
                        : undefined
                    }
                  />
                ),
              },
            ]
          : []),
        ...fromApps,
        ...[history, activity, settings].flatMap((page) => page ?? []),
      ]
    : [];
  const initial =
    props.openPage ??
    (props.openFirstPage || !capability
      ? undefined
      : capability.kind === "button"
        ? buttonPage
          ? "apps"
          : "activity"
        : pageOf[capability.kind]);
  const [selection, setSelection] = useState<{
    detailKey: string;
    page: string;
  } | null>(null);
  const selected = selection?.detailKey === detailKey ? selection : null;
  const openingPage = initial ?? (controlTile ? undefined : after[0]?.id);
  const page = selected?.page ?? openingPage;
  // A player's Remote keeps Playing's colour, so the two read as one
  // player's. Pages to read closely, its data and its Settings, are on solid
  // Carbon; its controls stay on the glass.
  const tint =
    page !== undefined && readOnSolid.has(page)
      ? solidCarbon
      : page === "playing" || page === "remote"
        ? playingTint
        : null;
  const onPageChange = (page: string) => setSelection({ detailKey, page });
  const [homeFailure, setHomeFailure] = useState<HomeFailure>();

  return (
    <Overlay
      container={props.container}
      open={props.open && hasDetail}
      onClose={onClose}
      onCovering={props.onCovering}
      title={name}
      tint={tint}
      subtitle={
        tile && (
          <span lang={language}>
            {words.subtitle(
              room?.name ?? words.noRoom,
              openedPlayer &&
                status &&
                sharing.length > 0 &&
                device?.availability !== "offline"
                ? words.sharedWith(status, sharing)
                : (status ?? ""),
            )}
          </span>
        )
      }
      leading={
        device &&
        props.home.devices && (
          <OnHomeButton
            device={device}
            home={props.home}
            on={props.home.devices.includes(device.id)}
            onFailure={setHomeFailure}
          />
        )
      }
      footer={
        homeFailure &&
        homeFailure.device === device?.id && (
          <Problem title={homeFailure.title}>{homeFailure.reason}</Problem>
        )
      }
    >
      {tile && hasDetail && (
        <HistoryKeptProvider value={historyKept}>
          {device && control?.kind === "switch" && controlTile ? (
            <SwitchControls
              key={detailKey}
              name={name}
              type={device.type}
              on={control.state?.on ?? false}
              detail={powerUse}
              disabled={controlTile.disabled}
              failures={controlTile.failures}
              onSwitch={(on) =>
                void devices.command(controlTile, { on }).catch(() => undefined)
              }
              pages={after}
              initial={initial}
              onPageChange={onPageChange}
              show={show}
            />
          ) : control && controlTile ? (
            <LightControls
              // Each tile's detail opens afresh, on its own page.
              key={detailKey}
              name={name}
              features={
                control.kind === "light" ? control.features : switchFeatures
              }
              state={control.state ?? { on: false }}
              detail={powerUse}
              disabled={controlTile.disabled}
              failures={controlTile.failures}
              onCommand={(command) =>
                void devices
                  .command(controlTile, command)
                  .catch(() => undefined)
              }
              pages={after}
              initial={initial}
              onPageChange={onPageChange}
              show={show}
            />
          ) : (
            <SwipePages
              key={detailKey}
              label={name}
              pages={after}
              initial={initial}
              onPageChange={onPageChange}
              show={show}
            />
          )}
        </HistoryKeptProvider>
      )}
    </Overlay>
  );
}

// Apps' pages for the device, one after the other in a column 520 px wide
// at most, each under the shell's notice while its app isn't running.
function AppPages(props: {
  pages: ReturnType<typeof devicePages>;
  initialPage?: ReturnType<typeof devicePages>[number];
  openSettings: (app: string) => void;
  openStatus: () => void;
  household: ComponentProps<typeof DeviceFrame>["household"];
  isAway: boolean;
  onEscape: () => void;
}) {
  const initial = useRef<HTMLDivElement>(null);
  const initialId = props.initialPage?.id;
  const initialApp = props.initialPage?.app.info.id;
  useEffect(() => {
    const target = initial.current;
    const column = target?.parentElement;
    const scrollArea = target?.closest("[data-slot=scroll-area]");
    if (!target || !column || !scrollArea) return;

    // Earlier frames can grow as they load. Keep the opening page in view
    // until someone starts navigating the app pages themselves.
    const show = () => {
      if (!target.closest("[inert]")) {
        target.scrollIntoView({ block: "start", inline: "nearest" });
      }
    };
    const observer = new ResizeObserver(show);
    observer.observe(column);
    show();
    const stop = () => observer.disconnect();
    const events = ["pointerdown", "wheel", "keydown"];
    for (const event of events) scrollArea.addEventListener(event, stop, true);
    return () => {
      stop();
      for (const event of events)
        scrollArea.removeEventListener(event, stop, true);
    };
  }, [initialApp, initialId]);

  return (
    <div className="flex w-[520px] max-w-full flex-col gap-8">
      {props.pages.map(({ app, id, title, device }) => (
        <div
          key={`${app.info.id}/${id}/${device.id}`}
          ref={
            id === initialId && app.info.id === initialApp ? initial : undefined
          }
          className="flex flex-col gap-3"
        >
          <AppNotice
            app={app.info}
            permissionsAre="settings"
            openSettings={() => props.openSettings(app.info.id)}
            openStatus={props.openStatus}
          />
          <WhileNotRunning app={app.info} className="flex flex-col">
            <DeviceFrame
              app={app}
              page={id}
              title={title}
              device={device}
              household={props.household}
              isAway={props.isAway}
              onEscape={props.onEscape}
            />
          </WhileNotRunning>
        </div>
      ))}
    </div>
  );
}
