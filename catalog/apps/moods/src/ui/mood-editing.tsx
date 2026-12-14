import type { Room } from "@meetsanctum/app-sdk";
import {
  RoomIllustration,
  artworkOf,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogTitle,
  Switch,
  PageBar,
  Problem,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { moodColours } from "../moods/colours.js";
import {
  keyOf,
  lightKey,
  type MoodLight,
  type PreviewLight,
} from "../moods/light-states.js";
import type { Light } from "../targets.js";
import { moodsWords } from "../words";
import { restoreLights, type Mood } from "./mood-draft";
import { useMoodsApp } from "./state";

// The editor and gallery share a preview. Switching it off, cancelling or
// leaving restores the original lights. Save keeps the preview.

// Keep focus in the icon picker and return it to the icon beside the name.
export function EditorDialog(props: {
  title: string;
  onDone: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const { words } = useWords(moodsWords);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onCancel();
      }}
    >
      <DialogContent
        ref={dialog}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          const selected = dialog.current?.querySelector<HTMLElement>(
            '[aria-checked="true"]',
          );
          if (selected) {
            event.preventDefault();
            selected.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[calc(100dvh-2rem)] w-[21rem] max-w-[calc(100%-1.5rem)] overflow-y-auto p-0"
      >
        <div className="grid shrink-0 grid-cols-[minmax(4rem,1fr)_minmax(0,auto)_minmax(4rem,1fr)] items-center gap-2 px-4 py-3">
          <DialogTitle className="col-start-2 m-0 truncate text-xl leading-normal font-normal">
            {props.title}
          </DialogTitle>
          <Button
            type="button"
            size="bar-wide"
            className="justify-self-end"
            onClick={props.onDone}
          >
            {words.done}
          </Button>
        </div>
        {props.children}
      </DialogContent>
    </Dialog>
  );
}

export function previewAppearance(lights: readonly MoodLight[]) {
  const levels = lights.flatMap(({ state }) =>
    state.on ? [state.brightness ?? 100] : [],
  );
  const brightness =
    levels.reduce((sum, value) => sum + value, 0) / Math.max(1, levels.length);
  return { brightness, ...moodColours(lights.map((l) => l.state)) };
}

/**
 * The room as the mood lights it, heading the mood's editor and a scheduled
 * mood's. It follows every change; the room's name sits in its corner over
 * a fade, which keeps it readable on the lightest moods.
 */
export function MoodPreview({
  room,
  look,
}: {
  room: Room;
  look: Omit<ComponentProps<typeof RoomIllustration>, "artwork">;
}) {
  return (
    <div className="relative flex h-28 shrink-0 items-end overflow-hidden rounded-lg bg-(--carbon) text-white sm:h-33 md:h-44">
      <RoomIllustration artwork={artworkOf(room)} {...look} />
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-black/60 to-transparent md:h-20"
      />
      <span className="relative min-w-0 truncate px-3 py-2.5 text-[15px] leading-5 font-semibold text-shadow-[0_1px_3px_rgb(0_0_0/65%)] reduce-effects:text-shadow-[0_1px_0_rgb(0_0_0/65%)] md:px-4 md:py-3">
        {room.name}
      </span>
    </div>
  );
}

/** The one Preview mood switch, the same setting in the editor and its gallery. */
export function PreviewSwitch({ editing }: { editing: MoodEditing }) {
  const { words } = useWords(moodsWords);
  const ids = useId();
  const unavailable = !editing.previewing && !editing.canPreview;
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (editing.previewError) {
      section.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [editing.previewError]);
  const description = unavailable ? words.previewUnavailable : undefined;
  return (
    <section
      ref={section}
      aria-labelledby={`${ids}-label`}
      className="@container flex flex-col gap-2"
    >
      <Card>
        <label className="flex min-h-11 items-center justify-between gap-3 px-2.5 py-2">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              id={`${ids}-label`}
              className="text-[15px] leading-5 font-medium wrap-anywhere"
            >
              {words.previewMood}
            </span>
            {description && (
              <span
                id={`${ids}-description`}
                aria-live="polite"
                className="text-[13px] leading-[18px] text-muted-foreground wrap-anywhere"
              >
                {description}
              </span>
            )}
          </span>
          <Switch
            aria-label={words.previewMood}
            aria-describedby={description ? `${ids}-description` : undefined}
            checked={editing.previewing}
            disabled={editing.busy || unavailable}
            onCheckedChange={(checked) => void editing.changePreview(checked)}
          />
        </label>
      </Card>
      {editing.previewError && (
        <Problem title={editing.previewError.title}>
          {editing.previewError.reason}
        </Problem>
      )}
    </section>
  );
}

type PreviewError = "restoreFailed" | "previewFailed" | "previewPartial";

export function useMoodEditing(options: {
  roomId: string;
  /** The room's lights, as the editor shows them. */
  lights: readonly Light[];
  /** What the draft sets them to. */
  moodLights: MoodLight[];
  mood?: Mood;
  leave: () => void;
}) {
  const { roomId, lights, moodLights, mood, leave } = options;
  const { moods, schedules } = useMoodsApp();
  const { words } = useWords(moodsWords);
  const { preview } = moods;
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // What didn't happen, and what to do.
  const [error, setError] = useState<"save" | "delete">();
  const [previewError, setPreviewError] = useState<PreviewError>();
  // Save stays in the shell's bar even when the page is far down the list.
  useLayoutEffect(() => {
    if (error === "save") document.scrollingElement?.scrollTo(0, 0);
  }, [error]);
  const previewLights = useMemo(() => {
    const targets = new Set(
      moodLights.map((l) => lightKey(l.device, l.capability)),
    );
    return lights.filter(
      (light) =>
        targets.has(keyOf(light)) && light.device.availability !== "offline",
    );
  }, [lights, moodLights]);
  const canPreview = previewLights.length > 0;
  const [failures, setFailures] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );

  // What puts the lights back, from when the preview began until it ends.
  const restore = useRef<PreviewLight[] | null>(null);
  // One preview at a time, then the latest one asked for meanwhile.
  const sending = useRef<{
    next: { lights: PreviewLight[]; isRestore: boolean } | null;
    done?: Promise<boolean>;
  }>({
    next: null,
  });
  const send = useCallback(
    (lights: PreviewLight[], isRestore = false) => {
      const queue = sending.current;
      queue.next = { lights, isRestore };
      queue.done ??= (async () => {
        let problem: PreviewError | undefined;
        while (queue.next) {
          const next = queue.next;
          queue.next = null;
          try {
            const result = await preview(roomId, next.lights);
            if (result.failed.length === 0 && result.switched > 0) {
              problem = undefined;
              continue;
            }
            problem = next.isRestore
              ? "restoreFailed"
              : result.switched
                ? "previewPartial"
                : "previewFailed";
            if (!result.failed.length) continue;
            setFailures((current) => {
              const counted = new Map(current);
              for (const each of result.failed) {
                const key = lightKey(each.device, each.capability);
                counted.set(key, (counted.get(key) ?? 0) + 1);
              }
              return counted;
            });
          } catch {
            problem = next.isRestore ? "restoreFailed" : "previewFailed";
          }
        }
        queue.done = undefined;
        setPreviewError(problem);
        return problem === undefined;
      })();
      return queue.done;
    },
    [preview, roomId],
  );

  // While previewing, send changes to the draft. The tiles' order can
  // change with the screen's language without changing any light.
  const signature = previewing
    ? JSON.stringify(
        [...moodLights].sort((a, b) =>
          lightKey(a.device, a.capability).localeCompare(
            lightKey(b.device, b.capability),
          ),
        ),
      )
    : "";
  const latest = useRef(moodLights);
  latest.current = moodLights;
  useEffect(() => {
    if (previewing && restore.current) {
      restore.current = restoreLights(previewLights, restore.current);
    }
  }, [previewing, previewLights]);
  useEffect(() => {
    if (!previewing || !restore.current) return;
    // A light briefly included while browsing may drop out of the draft.
    // Return it to its original state along with the next preview.
    const targets = new Set(
      latest.current.map((light) => lightKey(light.device, light.capability)),
    );
    const dropped = restore.current.filter(
      (light) => !targets.has(lightKey(light.device, light.capability)),
    );
    const next = [...latest.current, ...dropped];
    if (next.length) void send(next);
  }, [previewing, signature, send]);

  // Leaving the page any other way puts the lights back too, after any
  // preview still on its way.
  useEffect(
    () => () => {
      if (restore.current?.length) void send(restore.current, true);
    },
    [send],
  );

  // Keep a failed restore visible. Another Cancel can leave without
  // sending the same commands to the room again.
  const putBack = async (after: "stay" | "leave") => {
    setPreviewing(false);
    setBusy(true);
    const saved = restore.current;
    restore.current = null;
    const restored = !saved?.length || (await send(saved, true));
    if (after === "stay" || !restored) setBusy(false);
    return restored;
  };

  const changePreview = async (enabled: boolean) => {
    if (busy || enabled === previewing || (enabled && !canPreview)) return;
    setPreviewError(undefined);
    if (!enabled) {
      await putBack("stay");
      return;
    }
    restore.current = restoreLights(previewLights);
    setPreviewing(true);
  };

  /** Saves through `write`, keeping the lights as the preview left them. */
  const save = async (write: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await write();
      restore.current = null;
      leave();
    } catch {
      setError("save");
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (await putBack("leave")) leave();
  };

  const remove = async () => {
    if (!mood) return;
    setError(undefined);
    if (!(await putBack("leave"))) {
      setConfirming(false);
      return;
    }
    try {
      await moods.remove(mood.id);
      // It is off its room's schedule now.
      void schedules.load().catch(() => undefined);
      leave();
    } catch {
      setError("delete");
      setConfirming(false);
      setBusy(false);
    }
  };

  /** The tiles, each showing a preview command that failed for it. */
  const withFailures = (tiles: Tile[]) =>
    tiles.map((tile) => {
      const failed = failures.get(tile.key);
      return failed ? { ...tile, failures: failed } : tile;
    });

  return {
    previewing,
    busy,
    confirming,
    setConfirming,
    saveError:
      error === "save" ? words.saveFailed(mood?.name ?? null) : undefined,
    deleteError:
      error === "delete" && mood ? words.deleteFailed(mood.name) : undefined,
    canPreview,
    previewError: previewError ? words[previewError] : undefined,
    changePreview,
    save,
    cancel,
    remove,
    withFailures,
  };
}

export type MoodEditing = ReturnType<typeof useMoodEditing>;

export function EditorHeader(props: {
  title: string;
  editing: MoodEditing;
  canSave: boolean;
  onSave: () => void;
  /**
   * The Mood gallery is open over the page: its own Cancel and Use mood
   * answer for it, so the page's wait until it closes.
   */
  paused?: boolean;
}) {
  const { language, words } = useWords(moodsWords);
  const waiting = props.editing.busy || !!props.paused;
  return (
    <>
      <PageBar
        title={props.title}
        titleLang={language}
        actions={[
          {
            id: "cancel",
            label: words.cancel,
            disabled: waiting,
            onPress: () => void props.editing.cancel(),
          },
          {
            id: "save",
            label: words.save,
            primary: true,
            disabled: waiting || !props.canSave,
            onPress: props.onSave,
          },
        ]}
      />
      {props.editing.saveError && (
        <Problem title={props.editing.saveError}>{words.checkMoods}</Problem>
      )}
    </>
  );
}

/**
 * Delete and any problem with it stay at the foot of a saved mood’s editor.
 * Cancel, which puts the lights back, and Save, which keeps them, are in
 * the top bar (EditorHeader). Delete asks first in an alert that names the
 * mood: focus starts on Cancel, so Return never deletes.
 */
export function EditorFooter(props: { editing: MoodEditing; mood?: Mood }) {
  const { editing, mood } = props;
  const { busy } = editing;
  const { schedules } = useMoodsApp();
  const { words } = useWords(moodsWords);
  const scheduled =
    mood !== undefined &&
    (schedules.of(mood.roomId)?.scheduled ?? []).some(
      (each) => each.moodId === mood.id,
    );
  return (
    <>
      {editing.deleteError && (
        <Problem title={editing.deleteError}>{words.checkMoods}</Problem>
      )}
      {mood && (
        <>
          <Button
            variant="destructive"
            onClick={() => editing.setConfirming(true)}
            disabled={busy}
            aria-haspopup="dialog"
            className="max-w-full self-start"
          >
            <span className="leading-tight whitespace-normal">
              {words.deleteMood}
            </span>
          </Button>
          <Dialog
            open={editing.confirming}
            onOpenChange={(open) => {
              if (!open && !busy) editing.setConfirming(false);
            }}
          >
            <DialogContent
              role="alertdialog"
              aria-describedby={undefined}
              className="flex w-[22rem] flex-col gap-5 p-5"
            >
              <DialogTitle className="m-0 text-[17px] leading-6 font-semibold wrap-anywhere">
                {words.deleteAsk(mood.name, scheduled)}
              </DialogTitle>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  autoFocus
                  disabled={busy}
                  onClick={() => editing.setConfirming(false)}
                >
                  {words.cancel}
                </Button>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void editing.remove()}
                >
                  {words.delete}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
}
