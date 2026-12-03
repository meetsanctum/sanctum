import type { DeviceInfo, FirmwareInfo, Language } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError } from "./core-fetch";
import { problemReason } from "./device-parts";
import { firmwareWords } from "./firmware-words";

// A device's firmware and Check connection in Settings → Devices: what the
// line says of an update and of the checks run from this page, which comes
// first on it, and the dialog that asks before an update starts. It is the
// same on every client, a shared one too.

/** A check run from this page, and what it found, until the next one. */
export type CheckResult =
  | { kind: "checking" }
  | { kind: "probing" }
  // Whether an update is available, as the device's firmware now says.
  | { kind: "checked" }
  | { kind: "probed"; answeredInMs: number | null }
  // What a press on the row couldn't do, said under the row.
  | { kind: "problem"; title: string; reason: string };

/** What a device's line starts with: what it says, and how. */
export type Status = {
  text: string;
  tone: "busy" | "plain" | "problem" | "done";
  // What follows it in the line's own colour, as an update under way
  // after what a check just found.
  then?: string;
  // An update's progress, while it runs.
  progress?: number;
};

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
// How long the line says a device was updated.
const updatedShownMs = 24 * hourMs;

// How long ago something happened, as a line says it.
function ago(
  words: {
    justNow: string;
    minutes: (minutes: number) => string;
    hours: (hours: number) => string;
  },
  at: string,
  now: number,
) {
  const ms = Math.max(0, now - Date.parse(at));
  if (ms < minuteMs) return words.justNow;
  if (ms < hourMs) return words.minutes(Math.floor(ms / minuteMs));
  return words.hours(Math.floor(ms / hourMs));
}

// An update under way: how far it has come and about how long it has left.
function updatingText(
  language: Language,
  progress: number,
  remainingSeconds: number | null,
) {
  const words = firmwareWords[language];
  const percent = Math.floor(progress);
  if (remainingSeconds === null) return words.updating(percent);
  if (remainingSeconds < 60) return words.updatingUnderAMinute(percent);
  const minutes = Math.round(remainingSeconds / 60);
  if (minutes < 90) return words.updatingMinutes(percent, minutes);
  return words.updatingHours(percent, Math.round(minutes / 60));
}

/** What a line says of a device that didn't answer Check connection. */
export const noAnswer = (language: Language) =>
  firmwareWords[language].noAnswer;

/** How long a device took to answer, in seconds to a tenth: 0.2. */
function answeredSeconds(ms: number) {
  return Math.max(0.1, Number((ms / 1000).toFixed(1)));
}

/** Another device of the same driver whose update is under way, if any. */
export function updatingBesides(
  device: DeviceInfo,
  devices: readonly DeviceInfo[],
) {
  return devices.find(
    (other) =>
      other.id !== device.id &&
      other.driver === device.driver &&
      other.firmware?.state === "updating",
  );
}

function updateStatus(
  language: Language,
  firmware: FirmwareInfo,
  busy: DeviceInfo | undefined,
  now: number,
): Status | null {
  const words = firmwareWords[language];
  switch (firmware.state) {
    case "updating": {
      const progress = firmware.progress ?? 0;
      // Nothing has come from the device yet.
      const isStarting = progress === 0 && firmware.remainingSeconds === null;
      return {
        text: isStarting
          ? words.updatingStarting
          : updatingText(language, progress, firmware.remainingSeconds),
        tone: "plain",
        progress,
      };
    }
    case "waiting":
      return { text: words.waiting, tone: "plain" };
    case "failed":
      return { text: words.failed(firmware.problem ?? null), tone: "problem" };
    case "available":
      return {
        text: busy ? words.availableOnce(busy.name) : words.available,
        tone: "plain",
      };
    case "current": {
      const { endedAt, checkedAt } = firmware;
      const isRecent =
        endedAt !== null &&
        now - Date.parse(endedAt) < updatedShownMs &&
        (checkedAt === null || checkedAt <= endedAt);
      return isRecent
        ? { text: ago(words.updated, endedAt, now), tone: "done" }
        : null;
    }
    default:
      return null;
  }
}

/**
 * What a device's line starts with, if anything, in the language given: a
 * check under way, then what the last check here found, so every check is
 * answered where it was asked, with an update under way or waiting after
 * it, then what is known of its firmware. The rest of the line follows.
 */
export function firmwareStatus(
  language: Language,
  device: DeviceInfo,
  devices: readonly DeviceInfo[],
  result: CheckResult | undefined,
  now: number,
): Status | null {
  const words = firmwareWords[language];
  if (result?.kind === "checking") {
    return { text: words.checkingUpdate, tone: "busy" };
  }
  if (result?.kind === "probing") {
    return { text: words.checkingConnection, tone: "busy" };
  }
  const firmware = device.firmware;
  const update =
    firmware &&
    updateStatus(language, firmware, updatingBesides(device, devices), now);
  const isRunning =
    firmware?.state === "updating" || firmware?.state === "waiting";
  const found: Status | null =
    result?.kind === "probed"
      ? result.answeredInMs === null
        ? { text: words.noAnswer, tone: "problem" }
        : {
            text: words.connected(answeredSeconds(result.answeredInMs)),
            tone: "plain",
          }
      : null;
  if (found) {
    return isRunning && update
      ? { ...found, then: update.text, progress: update.progress }
      : found;
  }
  if (isRunning) {
    return update;
  }
  if (
    result?.kind === "checked" &&
    firmware?.state === "current" &&
    firmware.checkedAt
  ) {
    return {
      text: ago(words.upToDate, firmware.checkedAt, now),
      tone: "plain",
    };
  }
  return update ?? null;
}

/** What the row's own button does, if it has one: start an update or try again. */
export function updateButton(
  language: Language,
  device: DeviceInfo,
  devices: readonly DeviceInfo[],
) {
  const state = device.firmware?.state;
  if (state !== "available" && state !== "failed") return null;
  const words = firmwareWords[language];
  return {
    label: state === "failed" ? words.tryAgain : words.update,
    disabled: updatingBesides(device, devices) !== undefined,
  };
}

/** Why a menu's firmware or connection check cannot run for a device, if it cannot. */
export function whyNot(
  language: Language,
  device: DeviceInfo,
  check: "update" | "probe",
) {
  const words = firmwareWords[language];
  if (check === "probe") {
    if (device.probe) return null;
    // A device with no capabilities is neither a remote nor a sensor: all
    // that can be said is that it can't be asked.
    const kinds = device.capabilities.map((each) => each.kind);
    if (kinds.length > 0 && kinds.every((kind) => kind === "button")) {
      return words.sleepsBetweenPresses;
    }
    // Its driver says it sleeps, as one on a battery does, before it has
    // said how full the battery is.
    return kinds.length > 0 &&
      kinds.every(
        (kind) => kind === "sensor" || kind === "motion" || kind === "contact",
      ) &&
      device.firmware?.sleeps === true
      ? words.sleepsBetweenReadings
      : words.cantBeAsked;
  }
  return device.firmware?.updatable ? null : words.noUpdates;
}

/**
 * Why a firmware action didn't go through, for a problem notice whose title
 * says which: only what the core reports, so an app that failed is never
 * put down to the device's power.
 */
export function firmwareReason(
  language: Language,
  error: unknown,
  what: "check" | "update" | "stop",
  appName: string | null,
) {
  const words = firmwareWords[language];
  if (error instanceof CoreError) {
    switch (error.code) {
      case "unavailable":
        return words.notRunning(appName);
      case "conflict":
        return what === "update" ? words.checkStatus : words.notNow;
      case "timeout":
        return words.noTimelyAnswer(appName);
      case "app_failed":
        return words.appFailed(appName);
    }
  }
  return problemReason(language, error);
}

export function firmwareProblem(
  language: Language,
  device: Pick<DeviceInfo, "name">,
  what: "check" | "stop",
  error: unknown,
  appName: string | null,
) {
  const words = firmwareWords[language];
  return {
    title:
      what === "check"
        ? words.notChecked(device.name)
        : words.notStopped(device.name),
    reason: firmwareReason(language, error, what, appName),
  };
}

/**
 * Asks before an update starts: how long it takes, what the device does
 * meanwhile and at the end, and that losing power is safe. A device that
 * sleeps updates once it wakes. Starting it is the dialog's one primary
 * action; Cancel or Escape leave it.
 */
export function UpdateDialog(props: {
  device?: DeviceInfo;
  appName: string | null;
  onClose: () => void;
  onUpdate: (device: DeviceInfo) => Promise<void>;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<DeviceInfo>(undefined);
  if (props.device) last.current = props.device;
  const device = last.current;
  const [problem, setProblem] = useState<string>();
  const [working, setWorking] = useState(false);
  const shown = useRef(props.device);
  shown.current = props.device;
  const { language, words: allWords } = useWords(firmwareWords);
  const words = allWords.dialog;

  useEffect(() => {
    setProblem(undefined);
    setWorking(false);
  }, [props.device?.id]);

  const firmware = device?.firmware;
  const sleeps = firmware?.sleeps ?? false;
  const isLight = device?.capabilities.some((each) => each.kind === "light");
  const isRemote =
    device !== undefined &&
    device.capabilities.length > 0 &&
    device.capabilities.every((each) => each.kind === "button");
  const again =
    firmware?.state === "failed"
      ? words.lastTime(firmware.problem ?? null)
      : null;
  const paragraphs = sleeps
    ? [
        again,
        isRemote ? words.sleepsBetweenPresses : words.sleeps,
        isRemote ? words.thenButtonsWork : words.thenItWorks,
      ]
    : [again, isLight ? words.slowLight : words.slow, words.keepOn];

  const start = async () => {
    if (!device) return;
    setWorking(true);
    setProblem(undefined);
    try {
      await props.onUpdate(device);
      if (shown.current?.id === device.id) props.onClose();
    } catch (error) {
      if (shown.current?.id !== device.id) return;
      setWorking(false);
      setProblem(firmwareReason(language, error, "update", props.appName));
    }
  };

  return (
    <Dialog
      open={!!props.device}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        lang={language}
        showCloseButton={false}
        // No button is the default, so the dialog is read before either.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {again
              ? words.titleAgain(device?.name ?? "")
              : words.title(device?.name ?? "")}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-col gap-2">
              {paragraphs.filter(Boolean).map((text) => (
                <p key={text} className="m-0">
                  {text}
                </p>
              ))}
            </div>
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <Problem title={words.notStarted(device?.name ?? "")}>
            {problem}
          </Problem>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={props.onClose}>
            {words.cancel}
          </Button>
          <Button type="button" disabled={working} onClick={() => void start()}>
            {working
              ? words.starting
              : sleeps
                ? words.updateWhenItWakes
                : words.update}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Keeps a page's sense of now a minute fresh, so "just now" moves on, while
 * it is enabled: from then on, as from the start.
 */
export function useMinuteClock(enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), minuteMs);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}
