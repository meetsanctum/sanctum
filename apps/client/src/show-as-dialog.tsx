import {
  deviceTypeTraits,
  showAsChoices,
  type DeviceInfo,
  type DeviceType,
  type Language,
} from "@meetsanctum/app-sdk";
import { Button, Input, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "./components/ui/radio-group";
import { devicePageWords } from "./device-page-words";
import { showAsOf } from "./device-parts";
import { deviceTypeIcon } from "./device-type-icons";

// What a plug or a switch is shown as, where its choices are too many for a
// submenu: a dialog of what it may power, its own type first and alone,
// then the light, the appliances and what is always on, each under its heading
// and by its title. A choice is saved as it is picked, a moment after the
// last, so stepping through the list with the arrow keys saves only where
// it stops; closing saves at once. An Other asks what it is, and the
// answer names the device after its room: "Living Room Aquarium".

// Past about five choices a submenu is too long to read, so it becomes a
// dialog.
const mostInAMenu = 5;

/** Whether a device's Show as opens the dialog rather than a submenu. */
export function showsAsInDialog(
  device: Pick<DeviceInfo, "type" | "shownAs" | "ownType">,
) {
  return showAsChoices(device).length > mostInAMenu;
}

// How long a pick waits for the next before it is saved, in ms.
const settleAfter = 400;

// The core's limit on a device's name, which the room's name and the
// answer share.
const longestName = 120;

type Group = "light" | "appliances" | "alwaysOn";

const groupOf = (type: DeviceType): Group =>
  type === "light"
    ? "light"
    : deviceTypeTraits(type).alwaysOn
      ? "alwaysOn"
      : "appliances";

/**
 * A plug's or a switch's choices as the dialog lists them: its own type,
 * then the light, the appliances and what is always on, each by its title in
 * the language given, with an Other at its group's end. Nothing for a
 * device that can only be shown as what it is.
 */
export function showAsGroups(
  language: Language,
  device: Pick<DeviceInfo, "type" | "shownAs" | "ownType">,
) {
  const showAs = showAsOf(language, device);
  if (!showAs) return null;
  const [own, ...others] = showAs.options;
  const byTitle = new Intl.Collator(language);
  const groups = (["light", "appliances", "alwaysOn"] as const)
    .map((group) => ({
      group,
      options: others
        .filter((option) => groupOf(option.id) === group)
        // An Other ends its group.
        .sort(
          (a, b) =>
            Number(deviceTypeTraits(a.id).named) -
              Number(deviceTypeTraits(b.id).named) ||
            byTitle.compare(a.title, b.title),
        ),
    }))
    .filter((each) => each.options.length > 0);
  return { ...showAs, own: own!, groups };
}

export function ShowAsDialog(props: {
  /** The device whose choice it is, while the dialog is open. */
  device?: DeviceInfo;
  /** The room it is in, which an Other's name starts with. */
  roomName: string | null;
  onShowAs: (
    device: DeviceInfo,
    shownAs: DeviceType | null,
  ) => Promise<boolean>;
  onName: (device: DeviceInfo, name: string) => void;
  onClose: () => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<DeviceInfo>(undefined);
  if (props.device) last.current = props.device;
  const device = last.current;
  const { language, words: allWords } = useWords(devicePageWords);
  const words = allWords.showAs;
  const ids = useId();
  const [picked, setPicked] = useState<string>();
  const [answer, setAnswer] = useState("");
  const pending = useRef<{ device: DeviceInfo; id: string }>(undefined);
  const latest = useRef<typeof pending.current>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const naming = useRef<HTMLDivElement>(null);

  const showAs = device ? showAsGroups(language, device) : null;
  const flush = () => {
    clearTimeout(timer.current);
    const waiting = pending.current;
    pending.current = undefined;
    if (!waiting || !showAs) return;
    void props
      .onShowAs(waiting.device, showAs.choice(waiting.id))
      .then((saved) => {
        if (!saved && latest.current === waiting) setPicked(undefined);
      });
  };

  const opened = props.device?.id;
  useEffect(() => {
    latest.current = undefined;
    setPicked(undefined);
    setAnswer("");
  }, [opened]);
  // A pick still waiting is saved when the dialog goes, as when an add
  // card it opened from is replaced.
  const flushing = useRef(flush);
  flushing.current = flush;
  useEffect(() => () => flushing.current(), []);
  // An Other's field, and then the name it makes, scroll into view as they
  // appear, at the foot of the list.
  const hasName = answer.trim() !== "";
  useEffect(() => {
    naming.current?.scrollIntoView?.({ block: "nearest" });
  }, [picked, hasName]);

  if (!showAs) return null;
  const current = picked ?? showAs.current;
  const { own, groups } = showAs;
  const asks = deviceTypeTraits(current).named;
  const named = answer.trim();
  // A room renamed while the answer is typed can push the name past the
  // limit, so the name is cut to fit.
  const fullName = (props.roomName ? `${props.roomName} ${named}` : named)
    .slice(0, longestName)
    .trimEnd();
  const answerLimit = Math.max(
    0,
    Math.min(
      80,
      longestName - (props.roomName ? props.roomName.length + 1 : 0),
    ),
  );

  const pick = (id: string) => {
    if (!device) return;
    setPicked(id);
    pending.current = { device, id };
    latest.current = pending.current;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, settleAfter);
  };
  const close = (event?: FormEvent) => {
    event?.preventDefault();
    flush();
    if (device && asks && named) props.onName(device, fullName);
    props.onClose();
  };

  const row = (option: { id: DeviceType; title: string }) => {
    const Icon = deviceTypeIcon(option.id);
    const isNamed = deviceTypeTraits(option.id).named;
    const label = isNamed
      ? groupOf(option.id) === "alwaysOn"
        ? words.otherAlwaysOn
        : words.otherAppliance
      : option.title;
    return (
      <div key={option.id} className="flex flex-col">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-muted">
          <RadioGroupItem value={option.id} aria-label={label} />
          <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
          <span aria-hidden="true">{isNamed ? words.other : option.title}</span>
        </label>
        {isNamed && current === option.id && (
          <div
            ref={naming}
            className="flex flex-col gap-1.5 ps-[3.75rem] pe-2 pb-2"
          >
            <label htmlFor={`${ids}-what`} className="text-[13px] font-medium">
              {words.whatIsIt}
            </label>
            <Input
              id={`${ids}-what`}
              value={answer}
              maxLength={answerLimit}
              onChange={(event) =>
                setAnswer(event.target.value.slice(0, answerLimit))
              }
              aria-describedby={named ? `${ids}-named` : undefined}
            />
            {named && (
              <span
                id={`${ids}-named`}
                className="text-[13px] text-muted-foreground"
              >
                {words.namedAs(fullName)}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <Dialog
      open={!!props.device}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent lang={language}>
        <form onSubmit={close} className="flex min-h-0 flex-col gap-5">
          <DialogHeader>
            <DialogTitle id={`${ids}-title`}>
              {words.title(device?.name ?? "")}
            </DialogTitle>
            <DialogDescription>{words.about}</DialogDescription>
          </DialogHeader>
          <RadioGroup
            value={current}
            onValueChange={pick}
            aria-labelledby={`${ids}-title`}
            className="-mx-2 max-h-[min(30rem,60dvh)] gap-0 overflow-y-auto"
          >
            {row(own)}
            {groups.map(({ group, options }) => (
              <div
                key={group}
                role="group"
                aria-labelledby={`${ids}-${group}`}
                className="flex flex-col"
              >
                <span
                  id={`${ids}-${group}`}
                  className="px-2 pt-3 pb-1 text-[13px] font-medium text-muted-foreground"
                >
                  {words[group]}
                </span>
                {options.map(row)}
              </div>
            ))}
          </RadioGroup>
          <DialogFooter>
            <Button type="submit">{words.done}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
