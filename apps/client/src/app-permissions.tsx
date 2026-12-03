import {
  aiAssistantPermission,
  permissionWords,
  type AppInfo,
  type Language,
  type PermissionInfo,
  type PermissionWords,
} from "@meetsanctum/app-sdk";
import { Button, Problem, Switch, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";

import { appsWords } from "./apps-words";
import { Section } from "./components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { permissionIconOf } from "./permission-icons";
import { settingsTitles } from "./settings-title-words";
import { shellWords } from "./shell-words";

// An app's permissions on its settings page: each in Sanctum's words, with
// the app's reason under it, Needed for those it can't work without, and a
// switch. Every client may switch any. Turning off one the app needs asks
// first, since the app then pauses; the rest switch at once. The core
// answers with the app as it is now, which the shell takes for everything
// that shows it. An app that acts as the household's AI assistant links
// straight to What AI agents can use, which limits what it can do.

/** A permission's detail with which one it is, as a port: "…, on port 7000". */
export function permissionDetail(words: PermissionWords) {
  return words.specific?.detail ?? words.detail;
}

/** What went wrong switching a permission, in words for the person. */
export function problemOf(
  language: Language,
  error: unknown,
  app: AppInfo,
  named: PermissionWords,
  granting: boolean,
) {
  const words = appsWords[language].permissions;
  const permission = named.specific?.title ?? named.title;
  if (
    !(error instanceof CoreError) ||
    error.code === "unknown" ||
    (error.status >= 500 &&
      error.code !== "unavailable" &&
      error.code !== "update_pending")
  ) {
    return {
      title: words.couldntConfirm(permission, granting),
      reason: words.checkIn(app.name),
    };
  }
  const { code } = error;
  return {
    title: words.notSwitched(permission, granting),
    reason:
      code === "unavailable"
        ? granting
          ? words.notGivenInTime(app.name)
          : words.notTakenInTime(app.name)
        : code === "conflict"
          ? words.underWay(app.name)
          : problemReason(language, error),
  };
}

export function PermissionsSection(props: {
  app: AppInfo;
  onChanged: (app: AppInfo) => void;
  // Opens What AI agents can use.
  onOpenCanUse?: () => void;
}) {
  const { app } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.permissions;
  const shell = useWords(shellWords).words;
  const { words: titles } = useWords(settingsTitles);
  // The switch being changed, shown where it is going until the core answers.
  const [pending, setPending] = useState<{ id: string; granted: boolean }>();
  const [asking, setAsking] = useState<PermissionInfo>();
  const [problem, setProblem] = useState<ReturnType<typeof problemOf>>();

  const change = async (request: PermissionInfo, granted: boolean) => {
    setPending({ id: request.id, granted });
    setProblem(undefined);
    try {
      props.onChanged(
        await coreJson<AppInfo>(
          `/api/apps/${encodeURIComponent(app.id)}/permissions/update`,
          { method: "POST", json: { permission: request.id, granted } },
        ),
      );
    } catch (error) {
      setProblem(
        problemOf(
          language,
          error,
          app,
          permissionWords(language, request.id),
          granted,
        ),
      );
    } finally {
      setPending(undefined);
    }
  };

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-app-permissions"
        title={words.title}
        hint={words.hint}
      >
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {app.requests.map((request) => {
            const permission = permissionWords(language, request.id);
            const detail = permissionDetail(permission);
            const Icon = permissionIconOf[permission.icon];
            const granted =
              pending?.id === request.id
                ? pending.granted
                : app.permissions.includes(request.id);
            return (
              <li key={request.id} className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
                >
                  <Icon className="size-4" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
                  {/* The reason is the point of the row, so the row wraps
                    rather than cut it short, on a phone too. */}
                  <span className="text-sm font-medium">
                    {permission.title}
                  </span>
                  <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                    {detail && `${detail}. `}
                    {request.reason}
                    {/* While it's off, when the app asks for it. */}
                    {!granted &&
                      request.asked &&
                      ` ${words.asked(request.asked)}`}
                  </span>
                </span>
                {request.needed && (
                  <span className="shrink-0 text-[13px] font-medium text-muted-foreground">
                    {words.needed}
                  </span>
                )}
                <Switch
                  // Two permissions may share a title, as two ports do: the
                  // detail tells their switches apart.
                  aria-label={
                    detail ? `${permission.title}. ${detail}` : permission.title
                  }
                  checked={granted}
                  disabled={pending !== undefined}
                  onCheckedChange={(next) => {
                    if (!next && request.needed) setAsking(request);
                    else void change(request, next);
                  }}
                />
              </li>
            );
          })}
        </ul>
        {props.onOpenCanUse &&
          app.requests.some(({ id }) => id === aiAssistantPermission) && (
            <Button
              variant="link"
              size="inline"
              className="self-start"
              onClick={props.onOpenCanUse}
            >
              {titles.canUse}
            </Button>
          )}
        {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
        <Dialog
          open={asking !== undefined}
          onOpenChange={(open) => {
            if (!open) setAsking(undefined);
          }}
        >
          {asking && (
            <DialogContent lang={language} showCloseButton={false}>
              <DialogHeader>
                <DialogTitle>
                  {words.turnOffQuestion(
                    permissionWords(language, asking.id).title,
                    app.name,
                  )}
                </DialogTitle>
                <DialogDescription>
                  {permissionDetail(permissionWords(language, asking.id)) &&
                    `${permissionDetail(permissionWords(language, asking.id))}. `}
                  {words.pauses(app.name)}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  variant="outline"
                  autoFocus
                  onClick={() => setAsking(undefined)}
                >
                  {shell.cancel}
                </Button>
                <Button
                  onClick={() => {
                    setAsking(undefined);
                    void change(asking, false);
                  }}
                >
                  {all.turnOff}
                </Button>
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>
      </Section>
    </div>
  );
}
