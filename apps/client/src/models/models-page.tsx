import type { AppInfo, ModelSourceInfo } from "@meetsanctum/app-sdk";
import {
  Button,
  type LiveFeed,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  CircleAlert,
  EllipsisVertical,
  KeyRound,
  Pencil,
  RefreshCw,
  Repeat,
  Trash2,
} from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { Section } from "../components";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { coreJson } from "../core-fetch";
import { settingsTitles } from "../settings-title-words";
import { shellWords } from "../shell-words";
import { AddSource } from "./add-source";
import { EditSource, type Editing } from "./edit-source";
import { LocalOrCloudLine } from "./local-or-cloud";
import { sourceIconOf } from "./source-check";
import { ollamaAppId } from "./add-sanctum";
import { NoModel } from "./no-model";
import { AppsUsing, TokensUsed } from "./usage";
import { useModels, type ModelsResponse } from "./data";
import {
  checkLine,
  sourceDetail,
  sourceLocalOrCloud,
  sourceName,
  type Place,
} from "./sentences";
import { modelsWords } from "./words";

// Settings → AI models: the sources of the home's AI model, the one in use
// first, then the others with Use, each Local or Cloud, with how its last
// check went and a menu to check it again, rename it, change its model or
// key, or remove it (edit-source.tsx); then the tokens used and the apps
// that use it (usage.tsx). Add a source adds Ollama on Sanctum, or looks at
// a computer's address or a provider's key before adding it; with no source
// yet, the page offers the places it can run instead (no-model.tsx). Every
// client sees and changes the same.

export function ModelsPage(props: {
  live: LiveFeed;
  page: ReactNode;
  // The home's apps, as the shell has them.
  apps: readonly AppInfo[];
  onAppAdded?: (app: AppInfo) => void;
  // Opens an app's page, as Ollama's.
  onOpenApp?: (appId: string) => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: titles } = useWords(settingsTitles);
  const { info, hasFailed, refresh, answered } = useModels(props.live);
  const [adding, setAdding] = useState(false);
  // Where Add a source starts, when the empty page asked where it runs, and
  // the choice that opened it, which gets focus back when it closes.
  const [start, setStart] = useState<Place>();
  const opener = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Editing>();
  const [isActing, setIsActing] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const supportsSanctum = info?.usage !== undefined;
  const sources = info?.sources ?? [];
  const isEmpty = info !== undefined && sources.length === 0;
  const inUse = sources.find((source) => source.inUse);
  const others = sources.filter((source) => !source.inUse);
  const hasOllamaPage = props.apps.some(
    (app) => app.id === ollamaAppId && app.pages.length > 0,
  );
  const focusAddSource = () =>
    (addButton.current ?? firstChoice.current)?.focus();

  const act = async (path: string) => {
    if (isActing) return;
    setIsActing(true);
    try {
      answered(
        await coreJson<ModelsResponse>(path, {
          method: "POST",
          signal: AbortSignal.timeout(10_000),
        }),
      );
    } catch {
      void refresh();
    } finally {
      setIsActing(false);
    }
  };
  const row = (source: ModelSourceInfo) => (
    <SourceRow
      key={source.id}
      source={source}
      isActing={isActing}
      onUse={() => void act(`/api/models/sources/${source.id}/use`)}
      onEdit={(action, trigger) => setEditing({ source, action, trigger })}
      onOpenOllama={
        hasOllamaPage && props.onOpenApp
          ? () => props.onOpenApp?.(ollamaAppId)
          : undefined
      }
    />
  );

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-models"
        title={titles.models}
        titleLang={language}
        // Until the first answer it isn't known whether the home has a
        // source or needs the empty page, so only the bar shows.
        hideBody={info === undefined && !hasFailed}
        action={
          // With no source yet, the empty page's places are the way in.
          sources.length > 0 && (
            <Button
              ref={addButton}
              disabled={isActing}
              onClick={() => {
                setStart(undefined);
                opener.current = null;
                setAdding(true);
              }}
            >
              {words.addSource}
            </Button>
          )
        }
        page={props.page}
      >
        {hasFailed && (
          // As System says it: the page asks again on its own.
          <p
            role="status"
            className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground"
          >
            {words.notRead}
          </p>
        )}
        {isEmpty && (
          <NoModel
            supportsSanctum={supportsSanctum}
            disabled={isActing}
            firstChoiceRef={firstChoice}
            onChoose={(place, button) => {
              setStart(place);
              opener.current = button;
              setAdding(true);
            }}
          />
        )}
        {info && sources.length > 0 && !inUse && (
          <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {words.noneInUseChoose}
          </p>
        )}
        {inUse && (
          <ul className="m-0 flex list-none flex-col p-0">{row(inUse)}</ul>
        )}
      </Section>
      {others.length > 0 && (
        <Section
          id="settings-models-other"
          title={words.otherSources}
          // About all of them, so beside their title, not under the last.
          hint={words.neverSwitches}
        >
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {others.map(row)}
          </ul>
        </Section>
      )}
      {info && sources.length > 0 && (
        <TokensUsed info={info} installed={props.apps} />
      )}
      {info && (sources.length > 0 || info.apps.length > 0) && (
        <AppsUsing
          apps={info.apps}
          installed={props.apps}
          onOpenApp={props.onOpenApp}
        />
      )}
      {info && (
        <>
          <AddSource
            open={adding}
            info={info}
            onOpenChange={setAdding}
            onAdded={answered}
            onCloseAutoFocus={() => {
              if (opener.current?.isConnected) opener.current.focus();
              else focusAddSource();
            }}
            apps={props.apps}
            supportsSanctum={supportsSanctum}
            start={start}
            onAppAdded={props.onAppAdded}
            onOpenApp={props.onOpenApp}
          />
          <EditSource
            editing={editing}
            info={info}
            onClose={() => setEditing(undefined)}
            onDone={answered}
            onFocusFallback={focusAddSource}
          />
        </>
      )}
    </div>
  );
}

function CheckStatus(props: { source: ModelSourceInfo }) {
  const clock = useHomeClock();
  const language = useWords(modelsWords).language;
  const line = checkLine(language, clock, props.source);
  if (!line) return null;
  return (
    <p
      role="status"
      className="m-0 flex items-start gap-2 text-[13px] leading-[18px] font-medium"
    >
      {line.tone === "problem" && (
        <CircleAlert
          aria-hidden="true"
          className="mt-px size-4 shrink-0 text-destructive"
        />
      )}
      <span className={line.tone === "plain" ? "text-muted-foreground" : ""}>
        {line.text}
      </span>
    </p>
  );
}

function SourceRow(props: {
  source: ModelSourceInfo;
  isActing: boolean;
  onUse: () => void;
  onEdit: (
    action: Editing["action"],
    trigger: HTMLButtonElement | null,
  ) => void;
  // Opens Ollama's page, for Ollama on Sanctum.
  onOpenOllama?: () => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  const { source } = props;
  const name = sourceName(language, source);
  const detailId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const Icon = sourceIconOf(source);
  const hasKey = source.kind !== "computer" && source.kind !== "sanctum";
  return (
    <li className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
        >
          <Icon className="size-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
          <span className="truncate text-sm font-medium">{name}</span>
          <span
            id={detailId}
            className="text-[13px] leading-[18px] font-medium text-muted-foreground"
          >
            <LocalOrCloudLine
              is={sourceLocalOrCloud(source)}
              detail={sourceDetail(language, source)}
            />
          </span>
        </span>
        {!source.inUse && (
          <Button
            variant="outline"
            size="sm"
            disabled={props.isActing}
            aria-describedby={detailId}
            onClick={props.onUse}
          >
            {words.use}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButton}
              variant="ghost"
              size="icon-sm"
              disabled={props.isActing}
              aria-label={shell.more(name)}
              aria-describedby={detailId}
            >
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent lang={language} align="end" className="w-48">
            <DropdownMenuItem
              disabled={source.checking}
              onSelect={() => props.onEdit("check", menuButton.current)}
            >
              <RefreshCw />
              {words.checkAgain}
            </DropdownMenuItem>
            {source.kind === "computer" && (
              <DropdownMenuItem
                onSelect={() => props.onEdit("rename", menuButton.current)}
              >
                <Pencil />
                {words.renameComputer}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => props.onEdit("model", menuButton.current)}
            >
              <Repeat />
              {words.changeModel}
            </DropdownMenuItem>
            {hasKey && (
              <DropdownMenuItem
                onSelect={() => props.onEdit("key", menuButton.current)}
              >
                <KeyRound />
                {words.replaceKey}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => props.onEdit("remove", menuButton.current)}
            >
              <Trash2 />
              {words.remove}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CheckStatus source={source} />
      {source.inUse && source.kind === "sanctum" && (
        <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {words.keepsLoaded}
          {props.onOpenOllama && (
            <>
              {" "}
              <Button variant="link" size="inline" onClick={props.onOpenOllama}>
                {words.manageOnOllama}
              </Button>
            </>
          )}
        </p>
      )}
    </li>
  );
}
