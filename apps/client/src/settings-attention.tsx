import type {
  AppInfo,
  AttentionReason,
  CapabilityInfo,
  DeviceInfo,
  ProbeResult,
  Room,
} from "@meetsanctum/app-sdk";
import type { Language } from "@meetsanctum/app-sdk";
import { Button, Problem, useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { AppIcon, plainIcon } from "./app-icon";
import { RestartButton } from "./app-state";
import { ReviewUpdate, waitsForRoom } from "./app-update-waiting";
import {
  appAttentionText,
  appsNotRunning,
  isStopped,
  attentionDetail,
  attentionText,
  isProblem,
  needingAttention,
  rankOf,
} from "./attention";
import { productName } from "./brand";
import { Section } from "./components";
import { CoreError, coreJson } from "./core-fetch";
import {
  firmwareReason,
  noAnswer,
  type CheckResult,
  type Status,
} from "./device-firmware";
import {
  DeviceIcon,
  problemReason,
  roomName,
  RoomPicker,
  updateDevice,
} from "./device-parts";
import { RepairDevice } from "./repair-device";
import { EditDevice, type Editing } from "./edit-device";
import { DeviceLine } from "./device-line";
import { SanctumAttentionRow } from "./settings-status";
import { settingsWords } from "./settings-words";
import { sameData } from "./same-data";
import type { SystemStatus } from "./system-status";
import { compare, list } from "@meetsanctum/app-sdk/words";

// Settings' Needs attention: first on the page while Sanctum itself, any app
// or any device needs someone. Sanctum leads, with its first problem, and
// opens System, where each says what to do. Each app that isn't running
// follows: a paused one opens its settings, where the permission it needs
// is, and one that stopped opens System, where Restart is. Each device has
// its fix in its row: Remove for one its network no longer has, Repair for
// one whose driver says what's wrong and how to set it right, Check
// connection for one that is offline, Turn on for what must stay on, as a
// fridge, and is off, a room for one in none. The same on
// every client, a shared one too. A row fixed from here stays, with a check
// and what was done, until Settings closes, so every fix is answered where
// it was asked; one that clears by itself, as a light switched back on at
// the wall, just goes. Nothing is dismissed: every row clears itself.
// Upkeep, such as a battery to replace, is not among them.

// A row's fix: the first of its reasons that has one.
type Fix = "remove" | "repair" | "probe" | "turnOn" | "room";

function fixOf(
  device: DeviceInfo,
  reasons: readonly AttentionReason[],
): Fix | null {
  for (const reason of reasons) {
    if (reason === "left") return "remove";
    if (reason === "problem" && device.problem?.repair) return "repair";
    if (reason === "offline" && device.probe) return "probe";
    if (reason === "off") return "turnOn";
    if (reason === "room") return "room";
  }
  return null;
}

// What a fix from here did, shown with a check once nothing else is left.
type Done = { text: string; reason: AttentionReason };

type Position = { reason: AttentionReason; name: string };

type Row = {
  device: DeviceInfo;
  reasons: AttentionReason[];
  done?: Done;
};

// "Sanctum, Moods and 2 devices", "Sanctum", "2 apps", "2 devices".
function hintOf(
  language: Language,
  sanctum: boolean,
  apps: readonly AppInfo[],
  devices: number,
) {
  const words = settingsWords[language];
  const parts = [
    ...(sanctum ? [productName] : []),
    ...(apps.length === 1
      ? [apps[0]!.name]
      : apps.length > 1
        ? [words.apps(apps.length)]
        : []),
    ...(devices > 0 ? [words.devices(devices)] : []),
  ];
  return parts.length === 0 ? undefined : list(language, parts);
}

// How long a device took to answer, in tenths of a second, at least one.
const answeredSeconds = (ms: number) =>
  Math.max(0.1, Number((ms / 1000).toFixed(1)));

// A row: its icon, its words and its fix, which a phone puts under them.
const rowLayout =
  "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 max-[520px]:grid-cols-[32px_minmax(0,1fr)] max-[520px]:items-start";
const fixPlace =
  "flex justify-end max-[520px]:col-start-2 max-[520px]:mt-2 max-[520px]:justify-start";

function RowButton(props: {
  label: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <span className={fixPlace}>
      <Button
        variant="outline"
        size="sm"
        aria-label={props.label}
        onClick={props.onClick}
      >
        {props.children}
      </Button>
    </span>
  );
}

// An app's name over what is wrong: in red with a sign for one that
// stopped, plain for one paused.
function AppLine(props: { app: AppInfo }) {
  const clock = useHomeClock();
  const stopped = isStopped(props.app);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
      <span className="truncate text-sm font-medium">{props.app.name}</span>
      <span
        className={`flex min-w-0 items-center gap-1 text-[13px] font-medium ${
          stopped ? "text-destructive" : "text-muted-foreground"
        }`}
      >
        {stopped && (
          <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        <span className="truncate">
          {appAttentionText(clock.language, clock, props.app)}
        </span>
      </span>
    </span>
  );
}

export function NeedsAttentionSection(props: {
  devices: readonly DeviceInfo[];
  rooms: readonly Room[];
  apps: AppInfo[];
  // The host's status: Sanctum leads while it has a problem.
  status?: SystemStatus;
  onOpenStatus?: () => void;
  /** Opens an app's settings, for one that is paused. */
  onOpenApp?: (id: string) => void;
}) {
  const { language, words: allWords } = useWords(settingsWords);
  const words = allWords.attention;
  const [done, setDone] = useState<Record<string, Done>>({});
  // A fix can change both the leading reason and the device's automatic
  // name. Keep its original sort position while it runs and afterwards.
  const [positions, setPositions] = useState<Record<string, Position>>({});
  // What Check connection found for each device, until the next check.
  const [results, setResults] = useState<Record<string, CheckResult>>({});
  // A room being saved, by device.
  const [moving, setMoving] = useState<Record<string, boolean>>({});
  // What must stay on being turned on, by device.
  const [turning, setTurning] = useState<
    Record<
      string,
      {
        before: CapabilityInfo[];
        seen: string[];
        replies?: CapabilityInfo[];
      }
    >
  >({});
  const clock = useHomeClock();
  // The device someone is about to remove, as the dialog takes it.
  const [removing, setRemoving] = useState<Editing>();
  // The device someone is repairing.
  const [repairing, setRepairing] = useState<DeviceInfo>();
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    for (const [id, command] of Object.entries(turning)) {
      const device = props.devices.find((each) => each.id === id);
      if (!device) continue;
      const seen = command.before.flatMap((before) => {
        const live = device.capabilities.find((each) => each.id === before.id);
        return command.seen.includes(before.id) ||
          (live && !sameData(live, before))
          ? [before.id]
          : [];
      });
      if (seen.length !== command.seen.length) {
        setTurning((current) => ({
          ...current,
          [id]: { ...current[id]!, seen },
        }));
      }
      if (!command.replies) continue;
      const switches = command.before.map((before, index) => {
        const live = device.capabilities.find((each) => each.id === before.id);
        const reply = command.replies![index]!;
        // A live confirmation or conflict may arrive before the response.
        // An unchanged snapshot still describes the state before the press.
        return live && seen.includes(before.id) && live.sync !== "pending"
          ? live
          : reply;
      });
      const failed = switches.some((each) => each.sync === "conflict");
      const confirmed = switches.every(
        (each) =>
          each.kind === "switch" &&
          each.sync === "synced" &&
          (each.observed?.on ?? each.state?.on) === true,
      );
      if (!failed && !confirmed) continue;
      if (failed) {
        const title = words.notTurnedOn(device.name);
        const reason = problemReason(language, new CoreError(409, "conflict"));
        setResults((current) => ({
          ...current,
          [id]: { kind: "problem", title, reason },
        }));
        setAnnouncement(`${title}. ${reason}`);
      } else {
        setDone((current) => ({
          ...current,
          [id]: { text: words.turnedOn, reason: "off" },
        }));
        setAnnouncement(words.isOnNow(device.name));
      }
      setTurning(({ [id]: _, ...rest }) => rest);
    }
  }, [turning, props.devices, words, language]);

  const needing = needingAttention(
    language,
    props.devices,
    props.rooms,
    props.apps,
  );
  // Keep an in-flight fix too: the live update can precede its response.
  const rows: Row[] = [
    ...needing.map((each) => ({ ...each, done: done[each.device.id] })),
    ...props.devices
      .filter(
        (device) =>
          (done[device.id] ||
            repairing?.id === device.id ||
            moving[device.id] ||
            turning[device.id] ||
            results[device.id]?.kind === "probing") &&
          !needing.some((each) => each.device.id === device.id),
      )
      .map((device) => ({ device, reasons: [], done: done[device.id] })),
  ];
  const positionOf = (row: Row): Position =>
    positions[row.device.id] ?? {
      reason: row.reasons[0]!,
      name: row.device.name,
    };
  const compareNames = compare(language);
  rows.sort((a, b) => {
    const first = positionOf(a);
    const second = positionOf(b);
    return (
      rankOf(first.reason) - rankOf(second.reason) ||
      compareNames(first.name, second.name)
    );
  });
  const sanctum =
    props.status && props.status.problems.length > 0 && props.onOpenStatus
      ? props.status
      : null;
  const apps = appsNotRunning(language, props.apps, props.status?.notSetUp);
  if (rows.length === 0 && !sanctum && apps.length === 0) {
    // The last row's outcome is still heard once the section has gone.
    return announcement ? (
      <p role="status" lang={language} className="sr-only">
        {announcement}
      </p>
    ) : null;
  }

  const appName = (device: DeviceInfo) =>
    props.apps.find((app) => app.id === device.driver)?.name ?? null;
  const found = (id: string, result?: CheckResult) =>
    setResults(({ [id]: _, ...rest }) =>
      result ? { ...rest, [id]: result } : rest,
    );

  const keepPosition = (device: DeviceInfo) => {
    const row = needing.find((each) => each.device.id === device.id)!;
    setPositions((current) => ({
      ...current,
      [device.id]: current[device.id] ?? {
        reason: row.reasons[0]!,
        name: device.name,
      },
    }));
  };

  const probe = async (device: DeviceInfo) => {
    setAnnouncement("");
    keepPosition(device);
    found(device.id, { kind: "probing" });
    try {
      const { answeredInMs } = await coreJson<ProbeResult>(
        "/api/devices/probe",
        { method: "POST", json: { id: device.id } },
      );
      if (answeredInMs === null) {
        found(device.id, { kind: "probed", answeredInMs });
        setAnnouncement(words.didntAnswer(device.name));
        return;
      }
      found(device.id);
      setDone((current) => ({
        ...current,
        [device.id]: {
          text: words.connected(answeredSeconds(answeredInMs)),
          reason: "offline",
        },
      }));
      setAnnouncement(words.isConnected(device.name));
    } catch (error) {
      const title = words.notChecked(device.name);
      const reason = firmwareReason(language, error, "check", appName(device));
      found(device.id, { kind: "problem", title, reason });
      setAnnouncement(`${title}. ${reason}`);
    }
  };

  // Turns on each of its switches that is off, as its page would: the
  // live update clears the reason, and the row says it was turned on.
  const turnOn = async (device: DeviceInfo) => {
    setAnnouncement("");
    keepPosition(device);
    const before = device.capabilities.filter(
      (each) => each.kind === "switch" && each.state?.on === false,
    );
    setTurning((current) => ({
      ...current,
      [device.id]: { before, seen: [] },
    }));
    found(device.id);
    try {
      const replies: CapabilityInfo[] = [];
      for (const each of before) {
        replies.push(
          await coreJson<CapabilityInfo>("/api/devices/command", {
            method: "POST",
            json: {
              device: device.id,
              capability: each.id,
              command: { on: true },
            },
          }),
        );
      }
      setTurning((current) => ({
        ...current,
        [device.id]: { ...current[device.id]!, replies },
      }));
    } catch (error) {
      const title = words.notTurnedOn(device.name);
      const reason = problemReason(language, error);
      found(device.id, { kind: "problem", title, reason });
      setAnnouncement(`${title}. ${reason}`);
      setTurning(({ [device.id]: _, ...rest }) => rest);
    }
  };

  const move = async (device: DeviceInfo, roomId: string | null) => {
    if (!roomId) return;
    setAnnouncement("");
    keepPosition(device);
    setMoving((current) => ({ ...current, [device.id]: true }));
    found(device.id);
    try {
      // The core may rename a device after its room, so the note says the
      // name it has now.
      const moved = await updateDevice(device.id, { roomId });
      const room = roomName(props.rooms, roomId);
      setDone((current) => ({
        ...current,
        [device.id]: {
          text: room === null ? words.movedElsewhere : words.movedTo(room),
          reason: "room",
        },
      }));
      setAnnouncement(
        room === null
          ? words.inAnotherRoomNow(moved.name)
          : words.inRoomNow(moved.name, room),
      );
    } catch (error) {
      const title = words.notMoved(device.name);
      const reason = problemReason(language, error);
      found(device.id, { kind: "problem", title, reason });
      setAnnouncement(`${title}. ${reason}`);
    } finally {
      setMoving(({ [device.id]: _, ...rest }) => rest);
    }
  };

  // Whether what a fix from here did leads its row: once the device no
  // longer has the reason it fixed, unless a problem remains, which leads
  // instead, the room it was moved to on its line. One that comes back,
  // as a light that goes offline again, leads again.
  const answers = (row: Row) =>
    row.done !== undefined &&
    !row.reasons.includes(row.done.reason) &&
    !row.reasons.some(isProblem);

  // What leads a row's line: a check under way or what it found, what a fix
  // from here did, or its most pressing reason.
  const statusOf = (row: Row): Status => {
    const result = results[row.device.id];
    if (result?.kind === "probing") {
      return { text: words.checking, tone: "busy" };
    }
    if (moving[row.device.id]) {
      return { text: words.savingRoom, tone: "busy" };
    }
    if (turning[row.device.id]) {
      return { text: words.turningOn, tone: "busy" };
    }
    if (answers(row)) return { text: row.done!.text, tone: "done" };
    if (row.reasons.length === 0 && repairing?.id === row.device.id) {
      return { text: repairing.problem!.words, tone: "problem" };
    }
    const lead = row.reasons[0]!;
    if (lead === "offline" && result?.kind === "probed") {
      return { text: noAnswer(language), tone: "problem" };
    }
    return {
      text: attentionText(language, lead, row.device, clock),
      tone: isProblem(lead) ? "problem" : "plain",
    };
  };

  const needed = rows.filter((row) => row.reasons.length > 0).length;
  return (
    <Section
      id="settings-attention"
      title={words.title}
      hint={hintOf(language, !!sanctum, apps, needed)}
    >
      <ul lang={language} className="m-0 flex list-none flex-col gap-3 p-0">
        {sanctum && (
          <li>
            <SanctumAttentionRow
              status={sanctum}
              onOpen={props.onOpenStatus!}
            />
          </li>
        )}
        {apps.map((app) => (
          <li key={app.id} className={rowLayout}>
            <AppIcon
              appId={app.id}
              icon={app.icon ?? plainIcon}
              className="size-8 [&_svg]:size-4"
            />
            <AppLine app={app} />
            {/* What gets the version it has running again comes first. */}
            {app.state === "failed" ? (
              <span className={fixPlace}>
                <RestartButton app={app} variant="outline" size="sm" />
              </span>
            ) : app.state === "stopped" ? (
              props.onOpenStatus && (
                <RowButton
                  label={words.openSystemToRestart}
                  onClick={props.onOpenStatus}
                >
                  {words.openSystem}
                </RowButton>
              )
            ) : app.waiting && !waitsForRoom(app.waiting) ? (
              <span className={fixPlace}>
                <ReviewUpdate
                  app={app}
                  waiting={app.waiting}
                  variant="outline"
                  size="sm"
                />
              </span>
            ) : (
              props.onOpenApp && (
                <RowButton
                  label={words.openSettingsOf(app.name)}
                  onClick={() => props.onOpenApp!(app.id)}
                >
                  {words.openSettings}
                </RowButton>
              )
            )}
          </li>
        ))}
        {rows.map((row) => {
          const { device } = row;
          const fix = fixOf(device, row.reasons);
          const result = results[device.id];
          return (
            <li key={device.id} className={rowLayout}>
              <DeviceIcon device={device} />
              <DeviceLine
                device={device}
                status={statusOf(row)}
                detail={attentionDetail(
                  language,
                  device,
                  answers(row) ? row.reasons : row.reasons.slice(1),
                  // A device moved from here says where already.
                  answers(row) && row.done!.reason === "room"
                    ? []
                    : props.rooms,
                )}
              />
              {fix && (
                <span className={fixPlace}>
                  {fix === "remove" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={words.removeDevice(device.name)}
                      onClick={() => setRemoving({ action: "remove", device })}
                    >
                      {words.remove}
                    </Button>
                  ) : fix === "repair" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={words.repairDevice(device.name)}
                      onClick={() => {
                        keepPosition(device);
                        setRepairing(device);
                      }}
                    >
                      {words.repair}
                    </Button>
                  ) : fix === "turnOn" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={words.turnOnDevice(device.name)}
                      disabled={!!turning[device.id]}
                      onClick={() => void turnOn(device)}
                    >
                      {words.turnOn}
                    </Button>
                  ) : fix === "probe" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={words.checkDevice(device.name)}
                      disabled={result?.kind === "probing"}
                      onClick={() => void probe(device)}
                    >
                      {result?.kind === "probed"
                        ? words.checkAgain
                        : words.checkConnection}
                    </Button>
                  ) : (
                    <RoomPicker
                      device={device}
                      rooms={props.rooms}
                      unset={words.chooseRoom}
                      disabled={moving[device.id]}
                      onChange={(roomId) => void move(device, roomId)}
                    />
                  )}
                </span>
              )}
              {result?.kind === "problem" && (
                <Problem
                  title={result.title}
                  announce={false}
                  className="col-span-full mt-2"
                >
                  {result.reason}
                </Problem>
              )}
            </li>
          );
        })}
      </ul>
      <p role="status" lang={language} className="sr-only">
        {announcement}
      </p>
      {/* The shell's devices follow the removal live. */}
      <EditDevice
        editing={removing}
        appName={removing ? appName(removing.device) : null}
        onClose={() => setRemoving(undefined)}
        onChanged={() => undefined}
        onRemoved={(id) => {
          if (removing?.device.id === id) {
            setAnnouncement(words.isRemoved(removing.device.name));
          }
          // Its row may have been the last, so nothing waits to reopen. A
          // removal that ends after its dialog closed leaves another
          // device's dialog open.
          setRemoving((current) =>
            current?.device.id === id ? undefined : current,
          );
        }}
        onForgotten={() => undefined}
      />
      <RepairDevice
        device={repairing}
        devices={props.devices}
        appName={repairing ? appName(repairing) : null}
        onClose={() => setRepairing(undefined)}
        onRepaired={(device) => {
          setDone((current) => ({
            ...current,
            [device.id]: { text: words.repaired, reason: "problem" },
          }));
          setAnnouncement(words.isRepaired(device.name));
        }}
      />
    </Section>
  );
}
