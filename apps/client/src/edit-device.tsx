import type { DeviceInfo, HistoryKept } from "@meetsanctum/app-sdk";
import { Button, Input, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";

import { CoreError, coreJson } from "./core-fetch";
import { devicePageWords } from "./device-page-words";
import { problemReason, updateDevice } from "./device-parts";
import { useHistoryKept } from "./history-kept";

// Renaming a device, no longer keeping its history and removing it, from
// a device's Settings and Needs attention.

/** What a device's Settings asks of a dialog. */
export type EditAction = "rename" | "forget" | "remove";

export type Editing = {
  action: EditAction;
  device: DeviceInfo;
};

/** Keeps a device's history, or stops keeping it, which deletes it. */
export function keepHistory(device: string, kept: boolean) {
  return coreJson<HistoryKept>("/api/history/keep", {
    method: "POST",
    json: { device, kept },
  });
}

// Renaming a device, no longer keeping its history or removing it, after
// saying what that does. When its driver cannot take it off its network, as
// when the device does not answer, the dialog offers to remove it anyway.
// One its network no longer has is only forgotten.
export function EditDevice(props: {
  editing?: Editing;
  appName: string | null;
  onClose: () => void;
  onChanged: (device: DeviceInfo) => void;
  onRemoved: (id: string) => void;
  onForgotten: (id: string) => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<Editing>(undefined);
  const current = useRef(props.editing);
  current.current = props.editing;
  useEffect(
    () => () => {
      current.current = undefined;
    },
    [],
  );
  if (props.editing) last.current = props.editing;
  const editing = last.current;
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();
  // Why removing it needs force, once a removal could not take it off.
  const [stuck, setStuck] = useState<"unanswered" | "unavailable">();
  const [working, setWorking] = useState(false);
  const { language, words: allWords } = useWords(devicePageWords);
  const words = allWords.edit;
  const historyKept = useHistoryKept();

  useEffect(() => {
    setName(props.editing?.device.name ?? "");
    setProblem(undefined);
    setStuck(undefined);
    setWorking(false);
  }, [props.editing]);

  const device = editing?.device;
  const deviceName = device?.name ?? "";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !device) return;
    setWorking(true);
    setProblem(undefined);
    try {
      if (editing.action === "rename") {
        props.onChanged(
          await updateDevice(device.id, { name: name.trim() || null }),
        );
      } else if (editing.action === "forget") {
        const saved = historyKept.saving();
        await keepHistory(device.id, false);
        if (saved(false)) props.onForgotten(device.id);
      } else {
        await coreJson("/api/devices/remove", {
          method: "POST",
          json: { id: device.id, force: stuck !== undefined },
        });
        props.onRemoved(device.id);
      }
      if (current.current === editing) props.onClose();
    } catch (error) {
      if (current.current !== editing) return;
      setWorking(false);
      if (
        editing.action === "remove" &&
        !stuck &&
        error instanceof CoreError &&
        error.status >= 500
      ) {
        setStuck(error.code === "unavailable" ? "unavailable" : "unanswered");
        return;
      }
      setProblem(problemReason(language, error));
    }
  };

  const title =
    editing?.action === "rename"
      ? words.renameTitle
      : editing?.action === "forget"
        ? words.forgetTitle(deviceName)
        : stuck === "unanswered"
          ? words.didNotAnswer(deviceName)
          : stuck === "unavailable"
            ? words.cannotLeave(deviceName, props.appName)
            : words.removeTitle(deviceName);
  const description =
    editing?.action === "rename"
      ? words.renameAbout
      : editing?.action === "forget"
        ? words.forgetAbout
        : stuck === "unanswered"
          ? words.didNotAnswerAbout
          : stuck === "unavailable"
            ? words.cannotLeaveAbout(props.appName)
            : device?.leftAt
              ? words.leftAbout(props.appName)
              : words.removeAbout(props.appName);

  return (
    <Dialog
      open={!!props.editing}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent lang={language}>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {editing?.action === "rename" && (
            <Input
              aria-label={words.name}
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          )}
          {problem && (
            <Problem
              title={
                editing?.action === "rename"
                  ? words.notRenamed(deviceName)
                  : editing?.action === "forget"
                    ? words.historyNotDeleted(deviceName)
                    : words.notRemoved(deviceName)
              }
            >
              {problem}
            </Problem>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose}>
              {words.cancel}
            </Button>
            <Button
              type="submit"
              variant={editing?.action === "rename" ? "default" : "destructive"}
              disabled={working}
            >
              {editing?.action === "rename"
                ? words.save
                : editing?.action === "forget"
                  ? working
                    ? words.deleting
                    : words.deleteHistory
                  : working
                    ? words.removing
                    : stuck
                      ? words.removeAnyway
                      : words.remove}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
