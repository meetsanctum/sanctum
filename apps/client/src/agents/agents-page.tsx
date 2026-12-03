import type { AgentInfo } from "@meetsanctum/auth-protocol";
import type { AppInfo } from "@meetsanctum/app-sdk";
import {
  Button,
  Input,
  Problem,
  type LiveFeed,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  Bot,
  ChevronRight,
  EllipsisVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { AppIcon, plainIcon } from "../app-icon";
import { useAuthAttempt } from "../auth/use-auth-attempt";
import { Row, Section } from "../components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { linkedDevicesWords } from "../linked-devices-words";
import { settingsTitles } from "../settings-title-words";
import { shellWords } from "../shell-words";
import { AddAgent } from "./add-agent";
import { agentsWords } from "./agents-words";
import { useAgents, useAiCanUse } from "./data";
import {
  agentDetail,
  assistantAppState,
  assistantAppsOf,
  onCount,
} from "./sentences";

// Settings → AI agents: the AI programs on computers at home that use the
// home over MCP, each with who added it and when it was last seen, and a
// menu to rename or remove it, then the apps acting as the household's AI
// assistant, each opening its own page, where it's removed, then what they
// can use. Add an agent starts a setup whose prompt the person pastes into
// the agent. Every client sees and manages every agent.

type Editing = {
  action: "rename" | "remove";
  agent: AgentInfo;
  trigger: HTMLButtonElement | null;
};

export function AgentsPage(props: {
  apps: readonly AppInfo[];
  live: LiveFeed;
  // Opens What AI agents can use.
  onOpenCanUse: () => void;
  // Opens an app's page, whose Back names this one.
  onOpenApp: (appId: string) => void;
  // The page's way back.
  page: ReactNode;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(agentsWords);
  const { words: titles } = useWords(settingsTitles);
  const { agents, refresh } = useAgents();
  const { canUse, hasFailed, refresh: refreshCanUse } = useAiCanUse(props.live);
  const [editing, setEditing] = useState<Editing>();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const update = () => void refresh();
  const switchable = canUse?.areas.filter((area) => !area.always) ?? [];
  const assistants = assistantAppsOf(props.apps);

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-agents"
        title={titles.agents}
        titleLang={language}
        action={
          <Button
            ref={addButton}
            lang={language}
            onClick={() => {
              void refreshCanUse({ clear: true });
              setAdding(true);
            }}
          >
            {words.addAgent}
          </Button>
        }
        page={props.page}
      >
        {agents?.length === 0 && (
          <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {words.intro}
          </p>
        )}
        {((agents && agents.length > 0) || assistants.length > 0) && (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {agents?.map((agent) => (
              <AgentRow
                key={agent.id}
                agent={agent}
                detail={agentDetail(language, clock, agent, agents)}
                onEdit={(action, trigger) =>
                  setEditing({ action, agent, trigger })
                }
              />
            ))}
            {assistants.map((app) => (
              <AssistantAppRow
                key={app.id}
                app={app}
                onOpen={() => props.onOpenApp(app.id)}
              />
            ))}
          </ul>
        )}
      </Section>
      <ul className="m-0 flex shrink-0 list-none flex-col rounded-lg bg-card p-1.5 text-card-foreground">
        <li>
          <Button
            variant="row"
            size="row"
            type="button"
            onClick={props.onOpenCanUse}
          >
            <Row
              title={titles.canUse}
              detail={canUse ? onCount(language, switchable) : ""}
            />
            <ChevronRight
              aria-hidden="true"
              className="ms-auto size-4 shrink-0 text-muted-foreground"
            />
          </Button>
        </li>
      </ul>
      <EditAgent
        editing={editing}
        onFocusFallback={() => addButton.current?.focus()}
        onClose={() => setEditing(undefined)}
        onDone={update}
      />
      <AddAgent
        open={adding}
        onOpenChange={setAdding}
        apps={props.apps}
        canUse={hasFailed ? undefined : canUse}
        hasPermissionsFailed={hasFailed}
        onCloseAutoFocus={() => addButton.current?.focus()}
        onConnected={update}
      />
    </div>
  );
}

function AgentRow(props: {
  agent: AgentInfo;
  detail: string;
  onEdit: (
    action: Editing["action"],
    trigger: HTMLButtonElement | null,
  ) => void;
}) {
  const { language, words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const detailId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
      >
        <Bot className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span className="truncate text-sm font-medium">{props.agent.name}</span>
        <span
          id={detailId}
          className="text-[13px] leading-[18px] font-medium text-muted-foreground"
        >
          {props.detail}
        </span>
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menuButton}
            variant="ghost"
            size="icon-sm"
            aria-label={shell.more(props.agent.name)}
            aria-describedby={detailId}
            className="ms-auto"
          >
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent lang={language} align="end" className="w-44">
          <DropdownMenuItem
            onSelect={() => props.onEdit("rename", menuButton.current)}
          >
            <Pencil />
            {shell.rename}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => props.onEdit("remove", menuButton.current)}
          >
            <Trash2 />
            {words.remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

// An app acting as the household's AI assistant, by its own icon and name,
// opening its page. It has no menu: it keeps its name, and is removed in
// Apps. While it isn't working it stays in its place, saying so, its icon
// greyed out.
function AssistantAppRow(props: { app: AppInfo; onOpen: () => void }) {
  const { language, words } = useWords(agentsWords);
  const state = assistantAppState(language, props.app);
  return (
    <li>
      <Button
        variant="row"
        size="row"
        type="button"
        onClick={props.onOpen}
        className="-mx-2.5 w-[calc(100%+20px)]"
      >
        <AppIcon
          appId={props.app.id}
          icon={props.app.icon ?? plainIcon}
          className={cn(
            "size-8 [&_svg]:size-4",
            state && "opacity-45 grayscale",
          )}
        />
        <span className="flex min-w-0 flex-col gap-px leading-tight">
          <span className="truncate text-sm font-medium">
            {props.app.name}
            {state && <span className="text-muted-foreground"> ({state})</span>}
          </span>
          <span className="truncate text-[13px] font-medium text-muted-foreground">
            {words.assistantApp}
          </span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="ms-auto size-4 shrink-0 text-muted-foreground"
        />
      </Button>
    </li>
  );
}

// Renaming an agent, or removing it after saying what that does. An agent
// is a client of its own kind, so it's renamed and removed as clients are.
function EditAgent(props: {
  editing?: Editing;
  onFocusFallback: () => void;
  onClose: () => void;
  onDone: () => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<Editing>(undefined);
  if (props.editing) last.current = props.editing;
  const editing = last.current;
  const { language, words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const renameAbout = useWords(linkedDevicesWords).words.renameAbout;
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [working, setWorking] = useState(false);
  const wasRemoved = useRef(false);
  const { start, cancel } = useAuthAttempt();

  useEffect(() => {
    cancel();
    if (props.editing) wasRemoved.current = false;
    setName(props.editing?.agent.name ?? "");
    setProblem(undefined);
    setWorking(false);
  }, [props.editing, cancel]);

  const close = () => {
    cancel();
    props.onClose();
  };

  const renaming = editing?.action === "rename";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || working || (renaming && !name.trim())) return;
    const signal = start();
    setWorking(true);
    setProblem(undefined);
    try {
      await coreJson(
        renaming ? "/api/auth/clients/rename" : "/api/auth/clients/revoke",
        {
          method: "POST",
          signal,
          json: renaming
            ? { id: editing.agent.id, name: name.trim() }
            : { id: editing.agent.id },
        },
      );
      signal.throwIfAborted();
      wasRemoved.current = !renaming;
      props.onDone();
      props.onClose();
    } catch (error) {
      if (signal.aborted) return;
      setProblem({
        title: renaming
          ? shell.notRenamed(editing.agent.name)
          : words.notRemoved(editing.agent.name),
        reason: problemReason(language, error),
      });
      setWorking(false);
    }
  };

  return (
    <Dialog
      open={!!props.editing}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        lang={language}
        showCloseButton={renaming}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!wasRemoved.current && editing?.trigger?.isConnected)
            editing.trigger.focus();
          else props.onFocusFallback();
        }}
      >
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>
              {renaming
                ? words.renameTitle
                : words.removeTitle(editing?.agent.name ?? "")}
            </DialogTitle>
            <DialogDescription>
              {renaming ? renameAbout : words.removeAbout}
            </DialogDescription>
          </DialogHeader>
          {renaming && (
            <Input
              aria-label={shell.name}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
            />
          )}
          {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus={!renaming}
              onClick={close}
            >
              {shell.cancel}
            </Button>
            <Button
              type="submit"
              variant={renaming ? "default" : "destructive"}
              disabled={working || (renaming && !name.trim())}
            >
              {renaming ? shell.save : words.remove}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
