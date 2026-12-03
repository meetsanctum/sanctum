import {
  permissionWords,
  serviceStorageWords,
  type AppInfo,
  type AppShortfall,
  type AvailableApp,
  type Language,
  type PermissionInfo,
} from "@meetsanctum/app-sdk";
import { number } from "@meetsanctum/app-sdk/words";
import {
  Button,
  Problem,
  useLanguage,
  useWords,
  type PageParams,
} from "@meetsanctum/ui-sdk";
import { HardDrive, MemoryStick, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { AppIcon, plainIcon } from "./app-icon";
import { permissionDetail } from "./app-permissions";
import { appsWords } from "./apps-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { permissionIconOf } from "./permission-icons";
import { useSettingsOpener } from "./settings-opener";
import { appsSettingsPage, systemSettingsPage } from "./system-apps";
import { shellWords } from "./shell-words";
import { statusWords } from "./status-words";
import { formatBytes } from "./system-status";

// The sheet that adds an app the home could add, before any of its code
// runs: what it needs to work, each in Sanctum's words with the app's
// reason, then what it starts with that it could do without, and the memory
// and storage it takes, side by side above Cancel and Add, the same on every
// sheet. Every word is Sanctum's, drawn from the manifest,
// so no app can misstate what it asks for. What keeps it from being added
// is its title in place of the question, with what would help in place of
// the lists, and its button, in place of Add, closes the sheet onto the page
// where that's done. Its other optional permissions are asked where they're
// first used, as for every app. Add grants what's listed and starts the app.
// Each caller decides what to open after the sheet closes.

const mebibyte = 1024 * 1024;

// "60 MB", "1.5 GB".
export function sizeWords(language: Language, bytes: number) {
  const megabytes = bytes / mebibyte;
  if (megabytes >= 1024) {
    return `${number(language, Math.round((megabytes / 1024) * 10) / 10)} GB`;
  }
  const whole = Math.max(0, Math.floor(megabytes));
  return `${number(language, whole, { useGrouping: false })} MB`;
}

/**
 * The memory it may use, in words: its own container's cap, or about what
 * it takes with the services it starts, whose allowances aren't all caps.
 */
export function memoryWords(language: Language, app: AvailableApp) {
  const words = appsWords[language].add;
  const { servicesMemory } = app;
  if (servicesMemory === null) return words.notKnown;
  if (servicesMemory === undefined) {
    return words.upTo(sizeWords(language, app.memory * mebibyte));
  }
  return words.about(
    sizeWords(language, (app.memory + servicesMemory) * mebibyte),
  );
}

/** What it keeps on Sanctum, its services' where they keep more. */
export function storageWords(language: Language, app: AvailableApp) {
  const kept = app.requests
    .filter((request) => request.needed || request.startsOn)
    .map((request) => serviceOf(request.id))
    .map((name) =>
      name === undefined ? null : serviceStorageWords(language, name),
    )
    .find((words) => words !== null);
  return (
    kept ??
    appsWords[language].add.upTo(sizeWords(language, app.data * mebibyte))
  );
}

const serviceOf = (permission: string) =>
  permission.startsWith("services:")
    ? permission.slice("services:".length)
    : undefined;

/** Its memory and storage, side by side, the same on every sheet. */
export function AppSize(props: { app: AvailableApp }) {
  const { language, words } = useWords(statusWords);
  return (
    <>
      <SizeBadge
        icon={MemoryStick}
        label={words.tiles.memory}
        value={memoryWords(language, props.app)}
      />
      <SizeBadge
        icon={HardDrive}
        label={words.tiles.storage}
        value={storageWords(language, props.app)}
      />
    </>
  );
}

function SizeBadge(props: { icon: LucideIcon; label: string; value: string }) {
  const Icon = props.icon;
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-md bg-muted px-2.5 py-2">
      <Icon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-[11px] leading-[14px] font-medium text-muted-foreground">
          {props.label}
        </span>
        <span className="text-[13px] leading-[18px] font-medium text-foreground">
          {props.value}
        </span>
      </span>
    </div>
  );
}

/** The page of Settings where what keeps it from being added is fixed. */
export type ShortfallFix = { label: string; page: string; params?: PageParams };

/**
 * What keeps it from being added as a title, what would help, and the
 * button to where that's done.
 */
export function shortfallWords(
  language: Language,
  shortfall: AppShortfall,
  name: string,
  apps: readonly AppInfo[],
): { title: string; line: string; fix?: ShortfallFix } {
  const words = appsWords[language].add;
  const updateFix: ShortfallFix = {
    label: words.updateSanctum,
    page: systemSettingsPage,
    params: { card: "updates" },
  };
  switch (shortfall.kind) {
    case "sanctum":
      return {
        title: words.needsNewer(name),
        line: words.updateThenAdd(name),
        fix: updateFix,
      };
    case "pages":
      return shortfall.needs === "sanctum"
        ? {
            title: words.needsNewer(name),
            line: words.updateThenAdd(name),
            fix: updateFix,
          }
        : {
            title: words.outOfDate(name),
            line: words.newerWithUpdate(name),
            fix: updateFix,
          };
    case "memory": {
      // With no app that could be turned off, there's nothing to show.
      const canTurnOff = apps.some(
        (app) => !app.alwaysOn && app.state !== "off",
      );
      return canTurnOff
        ? {
            title: words.notEnoughMemory(name),
            line: words.turnOffAnApp(name),
            fix: { label: words.showApps, page: appsSettingsPage },
          }
        : {
            title: words.notEnoughMemory(name),
            line: words.moreMemoryThan(name),
          };
    }
    case "space": {
      // What's free may not cover what's kept for updates and the other
      // apps' data, so what to free can be more than it needs.
      const toFree =
        shortfall.toFree ??
        (shortfall.free > 0 ? shortfall.needs - shortfall.free : undefined);
      return {
        title: words.notEnoughStorage(name),
        line:
          toFree === undefined
            ? words.freeUpSome(name)
            : words.freeUp(name, formatBytes(language, toFree, "up")),
        fix: {
          label: words.freeUpSpace,
          page: systemSettingsPage,
          params: { card: "storage" },
        },
      };
    }
  }
}

/**
 * What the button to a shortfall's fix does: it closes the sheet,
 * then opens the page where that's done. None where Settings can't be
 * opened from here.
 */
export function useShortfallFix(
  fix: ShortfallFix | undefined,
  // Whether the sheet closed.
  close: () => boolean | Promise<boolean>,
) {
  const open = useSettingsOpener();
  return fix && open
    ? async () => {
        if (await close()) open(fix.page, fix.params);
      }
    : undefined;
}

/** Why an app wasn't added, or, added, didn't start. */
export function addProblemOf(
  language: Language,
  error: unknown,
  app: AvailableApp,
) {
  const words = appsWords[language].add;
  const code = error instanceof CoreError ? error.code : null;
  switch (code) {
    case "conflict":
      return {
        title: words.couldntAdd(app.name),
        reason: words.changedMeanwhile,
      };
    case "unavailable":
      return { title: words.couldntAdd(app.name), reason: words.cantAddNow };
    case "app_failed":
      return {
        title: words.didntStart(app.name),
        reason: words.addedNotStarted,
      };
    default:
      return {
        title: words.couldntAdd(app.name),
        reason: problemReason(language, error),
      };
  }
}

/**
 * What an app asks for, each with Sanctum's words for it and its reason.
 * Install sheets can group permissions that share a summary and reason.
 */
export function Asks(props: {
  requests: readonly PermissionInfo[];
  compact?: boolean;
}) {
  const language = useLanguage();
  const seen = new Set<string>();
  const rows = props.requests
    .map(({ id, reason }) => ({
      id,
      reason,
      words: permissionWords(language, id),
    }))
    .filter(({ words, reason }) => {
      if (!props.compact) return true;
      const key = JSON.stringify([words.title, words.detail, reason]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map(({ id, words, reason }) => {
        const Icon = permissionIconOf[words.icon];
        const detail = props.compact ? words.detail : permissionDetail(words);
        return (
          <li key={id} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8 text-foreground"
            >
              <Icon className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col gap-px leading-tight">
              <span className="text-sm font-medium text-foreground">
                {words.title}
              </span>
              <span className="text-[13px] leading-[18px] font-medium">
                {detail && `${detail}. `}
                {reason}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function AddAppSheet(props: {
  /** The app to add; none while the sheet is closed. */
  app: AvailableApp | undefined;
  /** What brought it up, above its title, as a stick plugged in. */
  lead?: string;
  offerId?: string;
  /** Someone pressed Add, whose answer the sheet then shows. */
  onAdding?: () => void;
  onAdded: (app: AppInfo) => void;
  apps: readonly AppInfo[];
  onClose: () => void | Promise<void>;
  onCloseForFix?: () => void | Promise<void>;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { app } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.add;
  const shell = useWords(shellWords).words;
  const [pending, setPending] = useState<"add" | "close">();
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const needed = app?.requests.filter((request) => request.needed) ?? [];
  const startsOn =
    app?.requests.filter((request) => !request.needed && request.startsOn) ??
    [];
  const [short] = app?.shortfalls ?? [];
  const blocked =
    short && app && shortfallWords(language, short, app.name, props.apps);
  const fix = blocked?.fix;

  const add = async () => {
    if (!app) return;
    setPending("add");
    setProblem(undefined);
    props.onAdding?.();
    try {
      const added = await coreJson<AppInfo>("/api/apps/add", {
        method: "POST",
        json: { id: app.id, version: app.version, offerId: props.offerId },
      });
      props.onAdded(added);
    } catch (error) {
      setProblem(addProblemOf(language, error, app));
    } finally {
      setPending(undefined);
    }
  };

  // Whether it closed.
  const close = async (onClose = props.onClose) => {
    if (pending) return false;
    setPending("close");
    setProblem(undefined);
    try {
      await onClose();
      return true;
    } catch (error) {
      setProblem({
        title: words.didntClose,
        reason: problemReason(language, error),
      });
      return false;
    } finally {
      setPending(undefined);
    }
  };
  const toFix = useShortfallFix(fix, () => close(props.onCloseForFix));

  return (
    <Dialog
      open={app !== undefined}
      onOpenChange={(next) => {
        if (!next) void close();
      }}
    >
      {app && (
        // A long list scrolls within the screen, Add with it.
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={props.onCloseAutoFocus}
          lang={language}
        >
          <DialogHeader className="gap-3">
            <AppIcon
              appId={app.id}
              icon={app.icon ?? plainIcon}
              className="size-12 [&_svg]:size-7"
            />
            {props.lead && (
              <p className="m-0 text-sm font-medium text-muted-foreground">
                {props.lead}
              </p>
            )}
            <DialogTitle>
              {blocked ? blocked.title : words.question(app.name)}
            </DialogTitle>
            {blocked ? (
              <DialogDescription className="rounded-md bg-muted px-3 py-2.5 text-foreground">
                {blocked.line}
              </DialogDescription>
            ) : (
              <DialogDescription asChild>
                <div className="flex flex-col gap-3">
                  {needed.length > 0 && (
                    <>
                      <p className="m-0">{words.needs}</p>
                      <Asks requests={needed} compact />
                    </>
                  )}
                  {startsOn.length > 0 && (
                    <>
                      <p className="m-0">{words.startsWith(startsOn.length)}</p>
                      <Asks requests={startsOn} compact />
                    </>
                  )}
                </div>
              </DialogDescription>
            )}
          </DialogHeader>
          {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
          {/* Its size, then Cancel and Add, or the way to what keeps it
              from being added, under it in the same two columns, so every
              sheet ends alike. */}
          <div className="grid grid-cols-2 gap-2">
            <AppSize app={app} />
            <Button
              variant="outline"
              className="mt-2"
              disabled={pending !== undefined}
              onClick={() => void close()}
            >
              {shell.cancel}
            </Button>
            {fix && toFix ? (
              <Button
                className="mt-2"
                disabled={pending !== undefined}
                onClick={() => void toFix()}
              >
                {fix.label}
              </Button>
            ) : (
              <Button
                className="mt-2"
                disabled={pending !== undefined || blocked !== undefined}
                onClick={() => void add()}
              >
                {pending === "add" ? words.adding : words.add}
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
