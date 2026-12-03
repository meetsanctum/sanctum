import type { ClientInfo, SetClientDrawing } from "@meetsanctum/auth-protocol";
import type { Language } from "@meetsanctum/app-sdk";
import { Button, Problem, Switch, useWords } from "@meetsanctum/ui-sdk";
import { useId, useLayoutEffect, useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { isDrawingChoices } from "./effects";
import { linkedDevicesWords } from "./linked-devices-words";

// Settings → Linked Devices → a client's Effects and motion: Reduce effects and
// Reduce motion for that client, each a switch of its own, applied as set.
// Any client sets any client's, as with its name.

const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";

/** What a client's row says it draws with, where something is reduced. */
export function drawnText(language: Language, client: ClientInfo) {
  if (!isDrawingChoices(client)) return null;
  const words = linkedDevicesWords[language];
  if (client.reduceEffects && client.reduceMotion) return words.reducedBoth;
  if (client.reduceEffects) return words.reducedEffects;
  if (client.reduceMotion) return words.reducedMotion;
  return null;
}

type DrawingChange = Omit<SetClientDrawing, "id">;

export function ClientDrawing(props: {
  /** The client whose drawing is open, as the list last read it. */
  client?: ClientInfo;
  onClose: () => void;
  /** The switch that was saved, as the core says it now is. */
  onChanged: (saved: SetClientDrawing) => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<ClientInfo>(undefined);
  if (props.client) last.current = props.client;
  const client = last.current;
  const openId = props.client?.id;
  const opening = useRef<object>(undefined);
  const saving = useRef(false);
  const [pending, setPending] = useState<{
    opening: object;
    change: DrawingChange;
  }>();
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const id = useId();
  const { language, words: allWords } = useWords(linkedDevicesWords);
  const words = allWords.drawing;

  useLayoutEffect(() => {
    if (!openId) return;
    opening.current = {};
    setProblem(undefined);
    return () => {
      opening.current = undefined;
    };
  }, [openId]);

  // A core from before the two were switches can't take them.
  const supported = isDrawingChoices(client);
  const draft = pending?.opening === opening.current ? pending : undefined;
  const effects = draft?.change.reduceEffects ?? client?.reduceEffects ?? false;
  const motion = draft?.change.reduceMotion ?? client?.reduceMotion ?? false;

  // One save at a time, so they reach the core in order; a press while one
  // is on its way is let go. The switches stay enabled, so focus stays.
  const save = async (change: DrawingChange) => {
    const opened = opening.current;
    if (!openId || !opened || !supported || saving.current) return;
    saving.current = true;
    setPending({ opening: opened, change });
    setProblem(undefined);
    try {
      const saved = await coreJson<ClientInfo>("/api/auth/clients/drawing", {
        method: "POST",
        json: { id: openId, ...change } satisfies SetClientDrawing,
      });
      props.onChanged({
        id: saved.id,
        ...("reduceEffects" in change && {
          reduceEffects: saved.reduceEffects,
        }),
        ...("reduceMotion" in change && { reduceMotion: saved.reduceMotion }),
      });
    } catch (error) {
      if (opening.current === opened) {
        const effectsChange = "reduceEffects" in change;
        const on = effectsChange ? change.reduceEffects : change.reduceMotion;
        setProblem({
          title: effectsChange
            ? on
              ? words.effectsNotOn
              : words.effectsNotOff
            : on
              ? words.motionNotOn
              : words.motionNotOff,
          reason: problemReason(language, error),
        });
      }
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  };

  return (
    <Dialog
      open={!!props.client}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent lang={language}>
        <DialogHeader>
          <DialogTitle>{allWords.effectsAndMotion}</DialogTitle>
          <DialogDescription>
            {supported ? words.about(client.name) : words.needsUpdate}
          </DialogDescription>
        </DialogHeader>
        {supported && (
          <div className="flex flex-col gap-5">
            <Setting
              id={`${id}-effects`}
              title={words.reduceEffects}
              about={words.reduceEffectsAbout}
              on={effects}
              onChange={(on) => void save({ reduceEffects: on })}
            />
            <Setting
              id={`${id}-motion`}
              title={words.reduceMotion}
              about={words.reduceMotionAbout}
              on={motion}
              onChange={(on) => void save({ reduceMotion: on })}
            />
          </div>
        )}
        {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
        <DialogFooter>
          <Button type="button" onClick={props.onClose}>
            {words.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// One setting: its name and its switch, and under them what it does.
function Setting(props: {
  id: string;
  title: string;
  about: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={props.id} className="text-sm font-medium">
          {props.title}
        </label>
        <Switch
          id={props.id}
          aria-describedby={`${props.id}-about`}
          checked={props.on}
          onCheckedChange={props.onChange}
        />
      </div>
      <span id={`${props.id}-about`} className={label}>
        {props.about}
      </span>
    </div>
  );
}
