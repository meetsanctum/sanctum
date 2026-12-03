import {
  type AppInfo,
  type DeviceInfo,
  type EntityInfo,
  type Room,
  type WorkflowInfo,
} from "@meetsanctum/app-sdk";
import {
  Button,
  PageBar,
  Problem,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState } from "react";

import { AppCanUseSection } from "./agents/app-section";
import { AppAdds } from "./app-adds";
import { GoBack, useGoBackTo } from "./app-go-back";
import { AppIcon, plainIcon } from "./app-icon";
import { appsWords } from "./apps-words";
import { useAppManifest } from "./app-manifest";
import { RemoveApp } from "./app-remove";
import { PermissionsSection } from "./app-permissions";
import { AppRunningSection } from "./app-running";
import { isStoppedFor, UpdateWaiting } from "./app-update-waiting";
import { AppNotice, turningOffWords } from "./app-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson } from "./core-fetch";
import { appStateWords } from "./app-state-words";
import { AppStatusMark, appStatus } from "./app-status";
import { problemReason } from "./device-parts";
import { PreferencesSection } from "./settings-preferences";
import { shellWords } from "./shell-words";
import { appSettingsTitle } from "./system-apps";

// Settings → Apps → the app: the same page for every app, drawn by the shell
// from the app's manifest and what the home knows now, so no app can hide,
// restyle or misstate what it may do. Its state first, and what needs
// someone, then its permissions with a switch each, what AI agents can use
// of it once the home has one, its preferences, and what it adds to the
// home. It is one of the app's two views, beside its main page: the top bar
// switches between them and holds the way out (app-views.ts), so its title
// is for screen readers. Everything on it is saved as it changes.

// Turning an app off, at the end of its settings. It changes every screen in the
// home and not only this one, so it asks first, naming what goes; Cancel is
// focused. Turning it back on asks nothing, since that only brings things back.
function TurnOff(props: { app: AppInfo; deviceCount: number }) {
  const { app } = props;
  const { language, words } = useWords(appsWords);
  const shell = useWords(shellWords).words;
  const [isAsking, setIsAsking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const turnOff = () => {
    setIsAsking(false);
    setProblem(undefined);
    coreJson<AppInfo>(`/api/apps/${encodeURIComponent(app.id)}/off`, {
      method: "POST",
      json: { off: true },
    }).catch((error: unknown) => setProblem(problemReason(language, error)));
  };
  return (
    <div lang={language} className="flex shrink-0 flex-col items-start gap-2">
      <Button variant="outline" onClick={() => setIsAsking(true)}>
        {words.turnOffApp(app.name)}
      </Button>
      {problem && (
        <Problem title={words.notTurnedOff(app.name)}>{problem}</Problem>
      )}
      <Dialog open={isAsking} onOpenChange={setIsAsking}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.turnOffQuestion(app.name)}</DialogTitle>
            <DialogDescription>
              {turningOffWords(language, app, props.deviceCount)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              autoFocus
              onClick={() => setIsAsking(false)}
            >
              {shell.cancel}
            </Button>
            <Button onClick={turnOff}>{words.turnOff}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// What the counts are made of, read when the page opens and again when the
// app changes.
function useHomeNow(app: AppInfo) {
  const [entities, setEntities] = useState<EntityInfo[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowInfo[]>([]);
  const id = app.id;
  const version = app.version;
  useEffect(() => {
    let isCurrent = true;
    coreJson<EntityInfo[]>(`/api/entities?app=${encodeURIComponent(id)}`)
      .then((next) => {
        if (isCurrent) setEntities(next);
      })
      .catch(() => undefined);
    coreJson<WorkflowInfo[]>("/api/workflows")
      .then((next) => {
        if (isCurrent) setWorkflows(next);
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [id, version]);
  return { entities, workflows };
}

export function AppPage(props: {
  app: AppInfo;
  apps: readonly AppInfo[];
  devices: readonly DeviceInfo[];
  rooms: readonly Room[];
  live: LiveFeed;
  /** Home's background, which the previews stand on. */
  background: string;
  onChanged: (app: AppInfo) => void;
  openStatus: () => void;
  // Opens What AI agents can use, which an item that needs one of its
  // areas leads to.
  openCanUse?: () => void;
  // It leaves once the app is removed.
  onRemoved: () => void;
}) {
  const { app } = props;
  const { language, words } = useWords(appStateWords);
  const manifest = useAppManifest(app, props.live);
  const { entities, workflows } = useHomeNow(app);
  const goBackTo = useGoBackTo(app);
  const state = appStatus(language, app);
  const deviceCount = props.devices.filter(
    (device) => device.driver === app.id,
  ).length;
  // Turn off and Go back are at the page's end and what they did at its start, so
  // someone who scrolled down to press one would see only the button go.
  const start = useRef<HTMLDivElement>(null);
  const showsAtStart =
    app.state === "off" || app.run?.update?.stage === "goingBack";
  const showedAtStart = useRef(showsAtStart);
  useEffect(() => {
    if (showsAtStart && !showedAtStart.current) {
      start.current?.scrollIntoView({ block: "center" });
    }
    showedAtStart.current = showsAtStart;
  }, [showsAtStart]);
  return (
    <>
      <PageBar
        title={appSettingsTitle(language, app.name)}
        titleLang={language}
      />
      <div ref={start} className="flex shrink-0 flex-col gap-3">
        <div className="flex items-center gap-3">
          <AppIcon
            appId={app.id}
            icon={app.icon ?? plainIcon}
            className="size-12 [&_svg]:size-7"
          />
          <span
            lang={language}
            className="flex min-w-0 flex-col gap-px leading-tight"
          >
            <span className="text-sm font-medium">
              {words.version(app.version)}
            </span>
            <span className="flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-muted-foreground">
              <AppStatusMark tone={state.tone} />
              {state.reason ? `${state.word} · ${state.reason}` : state.word}
            </span>
          </span>
        </div>
        {manifest?.summary && (
          <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {manifest.summary}
          </p>
        )}
      </div>
      {/* Stopped for want of what a new version needs, its notice says so;
          one turned off still offers Turn on. */}
      {!(
        app.waiting &&
        isStoppedFor(app, app.waiting) &&
        app.state !== "off"
      ) && (
        <AppNotice
          app={app}
          permissionsAre="below"
          openStatus={props.openStatus}
          deviceCount={deviceCount}
        />
      )}
      <UpdateWaiting app={app} />
      {app.requests.length > 0 && (
        <PermissionsSection
          app={app}
          onChanged={props.onChanged}
          onOpenCanUse={props.openCanUse}
        />
      )}
      <AppCanUseSection
        app={app}
        apps={props.apps}
        live={props.live}
        onOpenCanUse={props.openCanUse}
      />
      <PreferencesSection app={app} live={props.live} />
      {manifest && (
        <AppAdds
          app={app}
          manifest={manifest}
          background={props.background}
          now={{
            apps: props.apps,
            devices: props.devices,
            rooms: props.rooms,
            entities,
            workflows,
          }}
        />
      )}
      {manifest && app.run && (
        <AppRunningSection
          app={app}
          manifest={manifest}
          lastUpdate={goBackTo}
        />
      )}
      <div className="flex shrink-0 flex-wrap items-start gap-2 empty:hidden">
        <GoBack app={app} to={goBackTo} />
        {app.state !== "off" && !app.alwaysOn && (
          <TurnOff app={app} deviceCount={deviceCount} />
        )}
        {!app.alwaysOn && <RemoveApp app={app} onRemoved={props.onRemoved} />}
      </div>
    </>
  );
}
