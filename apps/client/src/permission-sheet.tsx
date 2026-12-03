import { permissionWords, type AppInfo } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { list } from "@meetsanctum/app-sdk/words";

import { AppIcon, plainIcon } from "./app-icon";
import { permissionDetail, problemOf } from "./app-permissions";
import { appsWords } from "./apps-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson } from "./core-fetch";
import { permissionIconOf } from "./permission-icons";
import { shellWords } from "./shell-words";

// The shell's sheet that asks for an app's optional permissions where its
// page is about to use them, and for a workflow piece as the editor adds it:
// each in Sanctum's words with the app's reason, so no app words the
// question itself. Allow turns them on through the grant route, and the
// shell takes the core's answer for everything that shows the app; Not now
// changes nothing and is not kept, so the next use asks again. One sheet at
// a time: a second ask waits.

type Asking = {
  id: number;
  app: string;
  permissions: readonly string[];
  resolve: (granted: boolean) => void;
};

/** Asking for apps' permissions: `ask` for the bridge, and the sheet to draw. */
export function usePermissionSheet(
  apps: readonly AppInfo[],
  onChanged: (app: AppInfo) => void,
) {
  const [queue, setQueue] = useState<readonly Asking[]>([]);
  const asked = useRef(0);
  const ask = useCallback(
    (app: string, permissions: readonly string[]) =>
      new Promise<boolean>((resolve) => {
        const id = ++asked.current;
        setQueue((current) => [...current, { id, app, permissions, resolve }]);
      }),
    [],
  );
  const [first] = queue;
  // Each ask is answered once, however often its sheet says it is done.
  const done = useCallback(
    (granted: boolean) => {
      if (!first) return;
      first.resolve(granted);
      setQueue((current) => current.filter((each) => each.id !== first.id));
    },
    [first],
  );
  const app = first && apps.find((each) => each.id === first.app);
  // An ask whose app has gone, as when it was removed meanwhile, can never
  // be shown: it is answered Not now, so the asks behind it can be.
  const gone = first !== undefined && app === undefined;
  useEffect(() => {
    if (gone) done(false);
  }, [gone, done]);
  const sheet = (
    <PermissionSheet
      // Each ask starts afresh, with no problem left from the last, and
      // stays itself while others queue behind it.
      key={first?.id ?? "none"}
      app={app}
      permissions={first?.permissions ?? []}
      onChanged={onChanged}
      onDone={done}
    />
  );
  return { ask, sheet };
}

function PermissionSheet(props: {
  app: AppInfo | undefined;
  permissions: readonly string[];
  onChanged: (app: AppInfo) => void;
  onDone: (granted: boolean) => void;
}) {
  const { app, onDone } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.permissions;
  const shell = useWords(shellWords).words;
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<ReturnType<typeof problemOf>>();
  // What is still off: one granted meanwhile, or by an Allow that failed
  // part way, isn't asked again.
  const off = app
    ? props.permissions.filter((id) => !app.permissions.includes(id))
    : [];
  const open = app !== undefined && props.permissions.length > 0;

  const allow = async () => {
    if (!app) return;
    setPending(true);
    setProblem(undefined);
    let current = app;
    try {
      for (const permission of off) {
        current = await coreJson<AppInfo>(
          `/api/apps/${encodeURIComponent(app.id)}/permissions/update`,
          { method: "POST", json: { permission, granted: true } },
        );
        props.onChanged(current);
      }
      onDone(true);
    } catch (error) {
      const failed = off.find((id) => !current.permissions.includes(id))!;
      setProblem(
        problemOf(
          language,
          error,
          app,
          permissionWords(language, failed),
          true,
        ),
      );
    } finally {
      setPending(false);
    }
  };

  // All of them are on already, as when another device allowed them.
  const allOn = open && off.length === 0 && !pending;
  useEffect(() => {
    if (allOn) onDone(true);
  }, [allOn, onDone]);
  const asks = off.map((id) => {
    const permission = permissionWords(language, id);
    return { id, ...permission, detail: permissionDetail(permission) };
  });
  const reasonOf = (id: string) =>
    app?.requests.find((request) => request.id === id)?.reason ?? "";
  return (
    <Dialog
      open={open && off.length > 0}
      onOpenChange={(next) => {
        if (!next && !pending) onDone(false);
      }}
    >
      {app && off.length > 0 && (
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader className="gap-3">
            <AppIcon
              appId={app.id}
              icon={app.icon ?? plainIcon}
              className="size-12 [&_svg]:size-7"
            />
            {/* Several permissions make a long question, on two lines. */}
            <DialogTitle className="leading-[22px] text-balance">
              {words.allow(
                app.name,
                list(
                  language,
                  asks.map((each) => words.inQuestion(each.title)),
                ),
              )}
            </DialogTitle>
            {asks.length === 1 ? (
              <DialogDescription>
                {asks[0]!.detail && `${asks[0]!.detail}. `}
                {reasonOf(asks[0]!.id)}
              </DialogDescription>
            ) : (
              <DialogDescription asChild>
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {asks.map((each) => {
                    const Icon = permissionIconOf[each.icon];
                    return (
                      <li key={each.id} className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8 text-foreground"
                        >
                          <Icon className="size-4" />
                        </span>
                        <span className="flex min-w-0 flex-col gap-px leading-tight">
                          <span className="text-sm font-medium text-foreground">
                            {each.title}
                          </span>
                          <span className="text-[13px] leading-[18px] font-medium">
                            {each.detail && `${each.detail}. `}
                            {reasonOf(each.id)}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </DialogDescription>
            )}
            <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
              {words.switchOffAgain(app.name, asks.length)}
            </p>
          </DialogHeader>
          {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => onDone(false)}
            >
              {words.notNow}
            </Button>
            <Button disabled={pending} onClick={() => void allow()}>
              {problem ? shell.tryAgain : words.allowButton}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
