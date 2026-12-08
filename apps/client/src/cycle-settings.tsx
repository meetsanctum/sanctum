import {
  cycleMinuteChoices,
  cycleWattChoices,
  deviceTypeTraits,
  type CycleSettings,
  type DeviceInfo,
  type Language,
} from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { ChevronDown, CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { cycleSettingsWords } from "./cycle-settings-words";
import { deviceProblem } from "./device-parts";

// A washing machine's, a dryer's or a dishwasher's Running and finished
// settings, from its menu in Settings → Devices: the line it runs over, the
// line it finishes under and how long it must stay under, each a short list
// of choices in place of its type's own, sent at once. What its plug draws
// now heads it, so anyone can read its idle draw off it. Use defaults shows
// once a value is the household's own. One the core didn't take goes back
// to what it had, with why in red. Its words are cycle-settings-words.*.ts'.

type Setting = keyof CycleSettings;
type Change = { [S in Setting]?: number | null };

const minute = 60_000;

/** Whether a device's menu offers Running and finished, and why it is dimmed where it can't. */
export function cycleSettingsState(
  device: DeviceInfo,
): "available" | "noPower" | "measuresTogether" | null {
  if (!deviceTypeTraits(device.type).cycle) return null;
  if (device.cycleSettings) return "available";
  return device.capabilities.some((each) => each.kind === "power")
    ? "measuresTogether"
    : "noPower";
}

/** The choices a setting offers, with the one it has, in order. */
export function cycleChoices(
  setting: Setting,
  settings: CycleSettings,
): number[] {
  const current = settings[setting];
  const choices: number[] =
    setting === "finishForMs"
      ? cycleMinuteChoices.map((minutes) => minutes * minute)
      : setting === "startWatts"
        ? // A running line over its finished line, a finished line under
          // its running line.
          cycleWattChoices.filter((watts) => watts > settings.finishWatts)
        : cycleWattChoices.filter((watts) => watts < settings.startWatts);
  return [...new Set([...choices, current])].sort((a, b) => a - b);
}

function valueWords(language: Language, setting: Setting, value: number) {
  const words = cycleSettingsWords[language];
  return setting === "finishForMs"
    ? words.minutes(Math.round(value / minute))
    : words.watts(value);
}

export function CycleSettingsDialog(props: {
  // The device as the list has it now, live; none while the dialog is closed.
  device?: DeviceInfo;
  onClose: () => void;
  onSave: (device: DeviceInfo, change: Change) => Promise<void>;
}) {
  const { language, words } = useWords(cycleSettingsWords);
  // What the dialog showed stays while it closes.
  const last = useRef<DeviceInfo>(undefined);
  if (props.device) last.current = props.device;
  const device = last.current;
  const settings = device?.cycleSettings;
  const open = props.device !== undefined;
  const meter = device?.capabilities.find((each) => each.kind === "power");
  const draws =
    meter?.kind === "power" && device?.availability !== "offline"
      ? meter.state?.power
      : undefined;

  // What was last sent from here, by setting, until the core has it, and
  // why one it didn't take was refused.
  const [sending, setSending] = useState<Change>({});
  const [failed, setFailed] = useState<Partial<Record<Setting, string>>>({});
  const [announcement, setAnnouncement] = useState("");
  const attempts = useRef<Partial<Record<Setting, symbol>>>({});
  const id = props.device?.id;
  useEffect(() => {
    setSending({});
    setFailed({});
    setAnnouncement("");
    attempts.current = {};
  }, [id]);

  const save = async (change: Change, done: string) => {
    if (!device) return;
    const mine = Symbol();
    const settings = Object.keys(change) as Setting[];
    for (const setting of settings) attempts.current[setting] = mine;
    setSending((current) => ({ ...current, ...change }));
    setFailed((current) => {
      const next = { ...current };
      for (const setting of settings) delete next[setting];
      return next;
    });
    const currentSettings = () =>
      settings.filter((setting) => attempts.current[setting] === mine);
    try {
      await props.onSave(device, change);
      if (currentSettings().length) setAnnouncement(done);
    } catch (error) {
      const current = currentSettings();
      if (!current.length) return;
      const why = deviceProblem(language, error);
      setFailed((previous) => ({
        ...previous,
        ...Object.fromEntries(current.map((each) => [each, why])),
      }));
      setAnnouncement(why);
    } finally {
      const current = currentSettings();
      if (current.length) {
        setSending((previous) => {
          const next = { ...previous };
          for (const setting of current) delete next[setting];
          return next;
        });
      }
    }
  };

  const rows: { setting: Setting; label: string; hint: string }[] = [
    { setting: "startWatts", label: words.startWatts, hint: words.startHint },
    {
      setting: "finishWatts",
      label: words.finishWatts,
      // Its own line, a little above what it draws while idle, until the
      // household sets one.
      hint:
        settings &&
        settings.own.finishWatts === undefined &&
        settings.finishWatts !==
          deviceTypeTraits(device?.type ?? "plug").cycle?.finishWatts
          ? words.finishLearnt
          : words.finishHint,
    },
    {
      setting: "finishForMs",
      label: words.finishForMs,
      hint: words.finishForHint,
    },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      <DialogContent
        lang={language}
        showCloseButton={false}
        className="gap-5.5 sm:max-w-130"
      >
        <DialogHeader className="gap-1">
          <DialogTitle>{words.title}</DialogTitle>
          <DialogDescription>
            {words.about(device?.name ?? "")}
            {typeof draws === "number" && ` ${words.drawsNow(draws)}`}
          </DialogDescription>
        </DialogHeader>
        {settings &&
          rows.map(({ setting, label, hint }) => {
            const asked = sending[setting];
            // A change on its way shows at once; a refused one goes back.
            const value = typeof asked === "number" ? asked : settings[setting];
            return (
              <Row
                key={setting}
                label={label}
                hint={hint}
                standing={
                  failed[setting]
                    ? { kind: "problem", text: failed[setting] }
                    : setting in sending
                      ? { kind: "pending", text: words.sending }
                      : null
                }
                value={valueWords(language, setting, value)}
                choices={cycleChoices(setting, settings).map((each) => ({
                  value: each,
                  label: valueWords(language, setting, each),
                }))}
                selected={value}
                onSelect={(chosen) => {
                  if (chosen === settings[setting]) return;
                  void save(
                    { [setting]: chosen },
                    words.set(label, valueWords(language, setting, chosen)),
                  );
                }}
              />
            );
          })}
        <p role="status" className="sr-only">
          {announcement}
        </p>
        <DialogFooter>
          {settings && Object.keys(settings.own).length > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                void save(
                  { startWatts: null, finishWatts: null, finishForMs: null },
                  words.defaultsSet,
                )
              }
            >
              {words.useDefaults}
            </Button>
          )}
          <Button onClick={props.onClose}>{words.done}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// One setting: its name with its choices beside it, then its hint, or how
// its change stands in place of it.
function Row(props: {
  label: string;
  hint: string;
  standing: { kind: "pending" | "problem"; text: string } | null;
  value: string;
  choices: { value: number; label: string }[];
  selected: number;
  onSelect: (value: number) => void;
}) {
  const base = useId();
  const ids = {
    label: `${base}-label`,
    hint: `${base}-hint`,
    control: `${base}-control`,
  };
  const { standing } = props;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <span id={ids.label} className="text-[15px] leading-5 font-medium">
          {props.label}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              id={ids.control}
              variant="outline"
              aria-labelledby={`${ids.label} ${ids.control}`}
              aria-describedby={ids.hint}
              className="shrink-0"
            >
              {props.value}
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuRadioGroup
              value={String(props.selected)}
              onValueChange={(value) => props.onSelect(Number(value))}
            >
              {props.choices.map((choice) => (
                <DropdownMenuRadioItem
                  key={choice.value}
                  value={String(choice.value)}
                >
                  {choice.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {standing ? (
        <div
          id={ids.hint}
          className={cn(
            "flex items-start gap-2 text-[13px] leading-[18px] font-medium",
            standing.kind === "problem" && "text-destructive",
          )}
        >
          {standing.kind === "pending" ? (
            <LoaderCircle
              aria-hidden="true"
              className="mt-px size-4 shrink-0 animate-spin motion-reduce:animate-none"
            />
          ) : (
            <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
          )}
          <span className="flex-1">{standing.text}</span>
        </div>
      ) : (
        <p
          id={ids.hint}
          className="m-0 text-[13px] leading-[18px] text-muted-foreground"
        >
          {props.hint}
        </p>
      )}
    </div>
  );
}
