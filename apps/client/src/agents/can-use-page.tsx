import {
  permissionWords,
  type AiAreaInfo,
  type AppInfo,
} from "@meetsanctum/app-sdk";
import { Button, Problem, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AppIcon, plainIcon } from "../app-icon";
import { appStateWords } from "../app-state-words";
import { Row, Section, SettingsPageBar } from "../components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { permissionIconOf } from "../permission-icons";
import { settingsTitles } from "../settings-title-words";
import { shellWords } from "../shell-words";
import { agentsWords } from "./agents-words";
import { switchArea, useAiCanUse } from "./data";
import {
  CanUseNote,
  CanUseRow,
  CanUseRows,
  switchProblem,
  useSwitchProblem,
} from "./rows";
import {
  areaDetail,
  offersOf,
  onCount,
  tellsWhosHome,
  turnOnWords,
} from "./sentences";

// Settings → AI agents → What AI agents can use: the core's areas, one list
// for every AI agent, then each app that offers some of what it has, with
// how many of its items are on, opening its settings page, where they're
// switched. The areas that tell who's home have a card of their own, and
// each asks before it turns on; everything else switches at once, and
// turning anything off never asks.

export function CanUsePage(props: {
  apps: readonly AppInfo[];
  live: LiveFeed;
  onOpenApp: (id: string) => void;
  onDone: () => void;
  backTo?: string;
}) {
  const { language, words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const { words: titles } = useWords(settingsTitles);
  const {
    canUse,
    acceptChange,
    hasFailed,
    problem: loadProblem,
    refresh,
  } = useAiCanUse(props.live);
  const [pending, setPending] = useState<{ id: string; on: boolean }>();
  const [asking, setAsking] = useState<string>();
  const areas = canUse?.areas ?? [];
  const [failure, setFailure] = useSwitchProblem(areas);
  const problem =
    failure &&
    switchProblem(
      language,
      permissionWords(language, failure.id).title,
      failure,
    );
  const isPrivacyProblem = failure && tellsWhosHome(failure.id);
  const focusAfterConfirm = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (asking || pending || !focusAfterConfirm.current) return;
    if (document.activeElement === document.body)
      focusAfterConfirm.current.focus();
    focusAfterConfirm.current = null;
  }, [asking, pending]);

  const change = async (id: string, on: boolean) => {
    setPending({ id, on });
    setFailure(undefined);
    try {
      acceptChange(await switchArea(id, on));
    } catch (error) {
      setFailure({ id, on, error });
      void refresh();
    } finally {
      setPending(undefined);
    }
  };

  const row = (area: AiAreaInfo) => {
    const permission = permissionWords(language, area.id);
    return (
      <CanUseRow
        key={area.id}
        icon={permissionIconOf[permission.icon]}
        title={permission.title}
        detail={areaDetail(language, area.id) ?? permission.detail}
        always={area.always}
        on={pending?.id === area.id ? pending.on : area.on}
        disabled={pending !== undefined}
        onSwitch={(on, trigger) => {
          if (on && tellsWhosHome(area.id)) {
            focusAfterConfirm.current = trigger;
            setAsking(area.id);
          } else void change(area.id, on);
        }}
      />
    );
  };

  const offering = props.apps.filter(
    (app) => offersOf(canUse, app.id).length > 0,
  );
  const asked = asking
    ? { id: asking, ...turnOnWords(language, asking) }
    : undefined;
  return (
    <div lang={language} className="contents">
      <SettingsPageBar
        title={titles.canUse}
        titleLang={language}
        backTo={props.backTo}
        onBack={props.onDone}
      />
      {hasFailed && !canUse && (
        <div className="flex flex-col items-start gap-2">
          <Problem title={words.canUseDidntLoad}>{loadProblem}</Problem>
          <Button variant="outline" onClick={() => void refresh()}>
            {shell.tryAgain}
          </Button>
        </div>
      )}
      {canUse && (
        <>
          <Section
            id="settings-ai-home"
            title={words.yourHome}
            hint={words.forEveryAgent}
          >
            <CanUseRows>
              {areas.filter((area) => !tellsWhosHome(area.id)).map(row)}
            </CanUseRows>
            {problem && !isPrivacyProblem && (
              <Problem title={problem.title}>{problem.reason}</Problem>
            )}
          </Section>
          <Section
            id="settings-ai-whos-home"
            title={words.whosHome}
            hint={words.asksFirst}
          >
            <CanUseRows>
              {areas.filter((area) => tellsWhosHome(area.id)).map(row)}
            </CanUseRows>
            <CanUseNote problem={isPrivacyProblem ? problem : undefined}>
              {words.toldWhatsOff}
            </CanUseNote>
          </Section>
          {offering.length > 0 && (
            <Section id="settings-ai-apps" title={words.inYourApps}>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {offering.map((app) => (
                  <li key={app.id}>
                    <Button
                      variant="row"
                      size="row"
                      type="button"
                      onClick={() => props.onOpenApp(app.id)}
                      className="-mx-2.5 w-[calc(100%+20px)]"
                    >
                      <AppIcon
                        appId={app.id}
                        icon={app.icon ?? plainIcon}
                        className="size-9 [&_svg]:size-5"
                      />
                      <Row
                        title={app.name}
                        detail={onCount(language, offersOf(canUse, app.id))}
                      />
                      <ChevronRight
                        aria-hidden="true"
                        className="ms-auto size-4 shrink-0 text-muted-foreground"
                      />
                    </Button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
      <Dialog
        open={asking !== undefined}
        onOpenChange={(open) => {
          if (!open) setAsking(undefined);
        }}
      >
        {asked && (
          <DialogContent
            lang={language}
            showCloseButton={false}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>{asked.title}</DialogTitle>
              <DialogDescription>{asked.description}</DialogDescription>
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
                  void change(asked.id, true);
                }}
              >
                {appStateWords[language].turnOn}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
