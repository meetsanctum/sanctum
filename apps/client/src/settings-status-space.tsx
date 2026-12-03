import type { Language } from "@meetsanctum/app-sdk";
import { list } from "@meetsanctum/app-sdk/words";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { productName } from "./brand";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { statusWords } from "./status-words";
import { formatBytes, serviceName } from "./system-status";
import { everyWhileShown } from "./while-shown";

// Free up space, the Storage card's last row on System: what it would free
// and what goes, asked first, naming what stays: the version running, the
// one before it, which a rollback needs, and on the dev channel the newest
// build. It then says so in place, with what the disk freed. With nothing
// to free the row says so, its button dimmed.

/** What GET /api/system/space answers. */
export type SpacePlan = {
  bytes: number;
  images: Array<{ service: string; version: string | null }>;
  devBuilds: number;
  keeps: { running: string; before: string | null; newest: string | null };
};

type State =
  | { at: "counting" }
  | { at: "counted"; plan: SpacePlan }
  | { at: "unknown" }
  | { at: "freeing"; plan: SpacePlan }
  | { at: "freed"; plan: SpacePlan; freed: number | null }
  | { at: "failed"; plan: SpacePlan; reason: Reason };

// Why it couldn't free up space, as the row says it.
type Reason = "busy" | "updaterAway" | "noAnswer";

// Sanctum's parts and its services as people know them.
const groupOf = (language: Language, service: string) =>
  service === "core" || service === "manager"
    ? productName
    : serviceName(language, service);

/** What goes: "11 dev builds and an old version of Zigbee". */
export function whatGoes(language: Language, plan: SpacePlan) {
  const { freeUp } = statusWords[language];
  const versions = new Map<string, Set<string>>();
  for (const image of plan.images) {
    const group = groupOf(language, image.service);
    const seen = versions.get(group) ?? new Set();
    seen.add(image.version ?? `${image.service}-${seen.size}`);
    versions.set(group, seen);
  }
  return list(language, [
    ...(plan.devBuilds === 0 ? [] : [freeUp.devBuilds(plan.devBuilds)]),
    ...[...versions].map(([group, seen]) =>
      freeUp.oldVersions(seen.size, group),
    ),
  ]);
}

/** What stays, in the dialog's words. */
export function whatStays(language: Language, plan: SpacePlan) {
  const { running, before, newest } = plan.keeps;
  return statusWords[language].freeUp.keeps(
    running,
    before && before !== running ? before : null,
    newest && newest !== running && newest !== before ? newest : null,
  );
}

// What's kept once there's nothing left to free.
const nothingLeft = (plan: SpacePlan) =>
  !plan.keeps.before
    ? "rest"
    : plan.keeps.newest && plan.keeps.newest !== plan.keeps.running
      ? "newest"
      : "before";

function reasonOf(error: unknown): Reason {
  const code = error instanceof CoreError ? error.code : undefined;
  if (code === "busy") return "busy";
  if (code === "manager_unavailable") return "updaterAway";
  return "noAnswer";
}

/** What Free up space would do, counted on opening and after an update. */
export function useSpace(updating: boolean, ended: string | undefined) {
  const [result, setResult] = useState<{
    ended: string | undefined;
    state: State;
  }>();
  const [cleanupRevision, setCleanupRevision] = useState(0);
  const state: State =
    !updating && result && result.ended === ended
      ? result.state
      : { at: "counting" };

  useEffect(() => {
    if (updating) return;
    let isCurrent = true;
    let stopRetrying: (() => void) | undefined;
    const count = async () => {
      try {
        const plan = await coreJson<SpacePlan>("/api/system/space");
        if (!isCurrent) return;
        setResult({ ended, state: { at: "counted", plan } });
        isCurrent = false;
        stopRetrying?.();
      } catch {
        if (!isCurrent) return;
        setResult({ ended, state: { at: "unknown" } });
        stopRetrying ??= everyWhileShown(5_000, () => void count());
      }
    };
    void count();
    return () => {
      isCurrent = false;
      stopRetrying?.();
    };
  }, [updating, ended]);

  const free = async (plan: SpacePlan) => {
    const request = { ended, state: { at: "freeing", plan } } as const;
    setResult(request);
    let next: State;
    try {
      const { freed } = await coreJson<{ freed: number | null }>(
        "/api/system/space/free",
        { method: "POST" },
      );
      next = { at: "freed", plan, freed };
    } catch (error) {
      next = { at: "failed", plan, reason: reasonOf(error) };
    }
    setResult((current) =>
      current === request ? { ended, state: next } : current,
    );
    // The registry may have removed some builds even if cleanup failed.
    setCleanupRevision((revision) => revision + 1);
  };
  return { state, free, cleanupRevision };
}

export type Space = ReturnType<typeof useSpace>;

/** Whether there is something to free now, which a problem's fix needs. */
export const hasSpaceToFree = ({ state }: Space) =>
  (state.at === "counted" || state.at === "failed") && state.plan.bytes > 0;

/** Free up space as a button, asked first: the row's, and the fix of storage almost full. */
export function FreeUpButton(props: { space: Space }) {
  const { state, free } = props.space;
  const { language, words } = useWords(statusWords);
  const [plan, setPlan] = useState<SpacePlan>();
  const canFree = hasSpaceToFree(props.space);
  const canConfirm = canFree && "plan" in state && state.plan === plan;
  return (
    <>
      <Button
        variant="outline"
        disabled={!canFree}
        className="shrink-0"
        onClick={() => {
          if ("plan" in state) setPlan(state.plan);
        }}
      >
        {state.at === "freeing" && (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        )}
        {words.freeUp.button}
      </Button>
      <Dialog
        open={plan !== undefined}
        onOpenChange={(open) => {
          if (!open) setPlan(undefined);
        }}
      >
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {words.freeUp.title(formatBytes(language, plan?.bytes ?? 0))}
            </DialogTitle>
            <DialogDescription>
              {plan &&
                words.freeUp.removes(
                  whatGoes(language, plan),
                  whatStays(language, plan),
                )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{words.cancel}</Button>
            </DialogClose>
            <Button
              disabled={!canConfirm}
              onClick={() => {
                if (!canConfirm || !plan) return;
                setPlan(undefined);
                void free(plan);
              }}
            >
              {words.freeUp.button}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The Storage card's last row. */
export function OldVersionsRow(props: { space: Space }) {
  const { state } = props.space;
  const { language, words } = useWords(statusWords);
  const { freeUp } = words;
  if (state.at === "freed") {
    return (
      <div role="status" className="flex items-start gap-3">
        <span className="flex size-6 shrink-0 items-center justify-center">
          <Check aria-hidden="true" className="size-5 text-green" />
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="text-sm leading-6 font-medium">
            {state.freed === null
              ? freeUp.freed
              : freeUp.freedSize(formatBytes(language, state.freed))}
          </span>
          <span className="text-[13px] font-medium text-muted-foreground">
            {freeUp.kept[nothingLeft(state.plan)]}
          </span>
        </span>
      </div>
    );
  }
  const problem = state.at === "failed";
  const line =
    state.at === "counting"
      ? freeUp.counting
      : state.at === "unknown"
        ? freeUp.cantCount
        : state.at === "freeing"
          ? freeUp.freeing
          : problem
            ? freeUp[state.reason]
            : state.plan.bytes > 0
              ? freeUp.toFree(
                  formatBytes(language, state.plan.bytes),
                  whatGoes(language, state.plan),
                )
              : freeUp.nothing[nothingLeft(state.plan)];
  return (
    <div
      role={state.at === "freeing" || problem ? "status" : undefined}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5"
    >
      <span className="flex min-w-0 flex-1 items-start gap-3">
        {problem && (
          <span className="flex size-6 shrink-0 items-center justify-center">
            <CircleAlert
              aria-hidden="true"
              className="size-5 text-destructive"
            />
          </span>
        )}
        <span className="flex min-w-[12rem] flex-col gap-px">
          <span
            className={cn(
              "text-sm leading-6 font-medium",
              problem && "text-destructive",
            )}
          >
            {problem ? freeUp.failed : freeUp.oldVersionsRow}
          </span>
          <span className="text-[13px] font-medium text-muted-foreground">
            {line}
          </span>
        </span>
      </span>
      <FreeUpButton space={props.space} />
    </div>
  );
}
