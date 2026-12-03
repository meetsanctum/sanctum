import {
  permissionWords,
  type AiCanUse,
  type AppInfo,
  type Language,
} from "@meetsanctum/app-sdk";
import {
  agentSetupCommand,
  agentSetupMs,
  type AgentSetupStarted,
  type AgentSetupStatus,
} from "@meetsanctum/auth-protocol";
import {
  Button,
  Input,
  Problem,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { Copy, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { appsWords } from "../apps-words";
import { useAuthAttempt } from "../auth/use-auth-attempt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { CoreError, coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { shellWords } from "../shell-words";
import { agentsWords } from "./agents-words";
import { missingWords, offersByGroup, offersOf } from "./sentences";

// Adding an AI agent: a name, with everything AI agents can use named under
// On and Off until you switch them on, then Continue starts a one-time setup
// and shows the prompt to paste into the agent, good for 10 minutes. The
// sheet watches the setup until the agent's connector has made its first
// call, then names the agent and where it connected from, so it can be told
// apart from another of the same name. While the prompt is needed Copy
// prompt is the primary action; once the agent has connected, Done is.
// Closing the sheet leaves the setup running, so an agent pasted into just
// before still connects and shows in the list.

const watchEvery = 1_500;
const watchTimeoutMs = 10_000;
const setupMinutes = agentSetupMs / 60_000;
type SetupProblem = { title: string; reason: string };

type Step =
  | { kind: "name" }
  | {
      kind: "prompt";
      name: string;
      setupId: string;
      code: string;
      byHand: boolean;
    }
  | { kind: "connected"; name: string; address: string; connectedAt: string }
  | { kind: "ended"; name: string; status: "expired" | "failed" | "cancelled" };

/** What a setup's prompt says to the agent. */
export function promptText(language: Language, code: string) {
  return agentsWords[language].prompt(agentSetupCommand(code));
}

/** Why a setup that ended before the agent connected ended. */
function endedWords(
  language: Language,
  name: string,
  status: Extract<Step, { kind: "ended" }>["status"],
) {
  const words = agentsWords[language];
  if (status === "expired")
    return {
      title: words.expired,
      description: words.expiredAbout(name, setupMinutes),
    };
  if (status === "failed")
    return { title: words.failed, description: words.failedAbout };
  return { title: words.cancelled, description: words.cancelledAbout(name) };
}

function startProblem(language: Language, error: unknown) {
  if (error instanceof CoreError && error.code === "busy") {
    return agentsWords[language].busy;
  }
  return problemReason(language, error);
}

export function AddAgent(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apps: readonly AppInfo[];
  canUse: AiCanUse | undefined;
  hasPermissionsFailed: boolean;
  onCloseAutoFocus: () => void;
  // The agent connected, so the list can show it.
  onConnected: () => void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const [step, setStep] = useState<Step>({ kind: "name" });
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<SetupProblem>();
  const setupAttempt = useAuthAttempt();
  // The latest, so watching doesn't start again each time the list renders.
  const onConnected = useRef(props.onConnected);
  onConnected.current = props.onConnected;

  // Each time the sheet opens it starts again from the name.
  useEffect(() => {
    if (!props.open) return;
    setStep({ kind: "name" });
    setName("");
    setWorking(false);
    setProblem(undefined);
  }, [props.open]);

  const start = async (agentName: string) => {
    if (working) return;
    const signal = setupAttempt.start();
    setWorking(true);
    setProblem(undefined);
    try {
      const started = await coreJson<AgentSetupStarted>(
        "/api/auth/agents/setup",
        { method: "POST", signal, json: { name: agentName } },
      );
      if (signal.aborted) return;
      setStep({
        kind: "prompt",
        name: agentName,
        setupId: started.setupId,
        code: started.code,
        byHand: false,
      });
    } catch (error) {
      if (!signal.aborted)
        setProblem({
          title:
            step.kind === "ended"
              ? words.couldntMakePrompt
              : appsWords[language].add.couldntAdd(agentName),
          reason: startProblem(language, error),
        });
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  };

  // Watching the setup while the sheet is open and the prompt is needed.
  const setupId = step.kind === "prompt" ? step.setupId : undefined;
  useEffect(() => {
    if (!props.open || !setupId) return;
    const controller = new AbortController();
    let isWatching = false;
    const watch = async () => {
      if (isWatching) return;
      isWatching = true;
      let status: AgentSetupStatus;
      try {
        status = await coreJson<AgentSetupStatus>(
          `/api/auth/agents/setup/${encodeURIComponent(setupId)}`,
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(watchTimeoutMs),
            ]),
          },
        );
      } catch (error) {
        // A setup the core no longer has has run out; anything else, the
        // next turn asks again.
        if (error instanceof CoreError && error.code === "not_found") {
          status = { status: "expired", name: "" };
        } else {
          return;
        }
      } finally {
        isWatching = false;
      }
      if (controller.signal.aborted) return;
      if (status.status === "connected") {
        setStep({
          kind: "connected",
          name: status.agent.name,
          address: status.address,
          connectedAt: status.connectedAt,
        });
        onConnected.current();
      } else if (status.status !== "waiting") {
        setStep((current) => ({
          kind: "ended",
          name: current.kind === "prompt" ? current.name : status.name,
          status: status.status,
        }));
      }
    };
    const timer = window.setInterval(() => void watch(), watchEvery);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [props.open, setupId]);

  const changeOpen = (open: boolean) => {
    if (!open) setupAttempt.cancel();
    props.onOpenChange(open);
  };
  const close = () => changeOpen(false);
  return (
    <Dialog open={props.open} onOpenChange={changeOpen}>
      <DialogContent
        lang={language}
        showCloseButton={false}
        className="sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          props.onCloseAutoFocus();
        }}
      >
        {step.kind === "name" && (
          <NameStep
            name={name}
            onName={setName}
            apps={props.apps}
            canUse={props.canUse}
            hasPermissionsFailed={props.hasPermissionsFailed}
            working={working}
            problem={problem}
            onCancel={close}
            onContinue={() => void start(name.trim())}
          />
        )}
        {step.kind === "prompt" && (
          <PromptStep
            key={step.byHand ? "command" : "prompt"}
            step={step}
            onByHand={(byHand) =>
              setStep((current) =>
                current.kind === "prompt" ? { ...current, byHand } : current,
              )
            }
            onDone={close}
          />
        )}
        {step.kind === "connected" && (
          <>
            <DialogHeader>
              <DialogTitle>{words.connected(step.name)}</DialogTitle>
              <DialogDescription>
                {words.connectedFrom(
                  step.address,
                  clock.timeText(new Date(step.connectedAt)),
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button autoFocus onClick={close}>
                {shell.done}
              </Button>
            </DialogFooter>
          </>
        )}
        {step.kind === "ended" && (
          <>
            <DialogHeader>
              <DialogTitle>
                {endedWords(language, step.name, step.status).title}
              </DialogTitle>
              <DialogDescription>
                {endedWords(language, step.name, step.status).description}
              </DialogDescription>
            </DialogHeader>
            {problem && (
              <Problem title={problem.title}>{problem.reason}</Problem>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                {shell.cancel}
              </Button>
              <Button
                autoFocus
                disabled={working}
                onClick={() => void start(step.name)}
              >
                {words.makeNewPrompt}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// The name, and everything AI agents can use, in Settings' order and words.
function NameStep(props: {
  name: string;
  onName: (name: string) => void;
  apps: readonly AppInfo[];
  canUse: AiCanUse | undefined;
  hasPermissionsFailed: boolean;
  working: boolean;
  problem?: SetupProblem;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const { words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const canContinue = !!props.canUse && !props.working && !!props.name.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canContinue) props.onContinue();
  };
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{words.addAgent}</DialogTitle>
        <DialogDescription>{words.about}</DialogDescription>
      </DialogHeader>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        {shell.name}
        <Input
          value={props.name}
          maxLength={60}
          placeholder={words.namePlaceholder}
          onChange={(event) => props.onName(event.target.value)}
          required
          autoFocus
        />
      </label>
      {props.canUse ? (
        <div className="flex min-h-0 flex-col gap-1.5">
          <span className="text-[13px] font-medium">{words.canUseList}</span>
          <CanUseList apps={props.apps} canUse={props.canUse} />
          <span className="text-[13px] leading-[18px] text-muted-foreground">
            {words.changeUnder}
          </span>
        </div>
      ) : props.hasPermissionsFailed ? (
        <Problem title={words.canUseDidntLoad}>{words.closeAndOpen}</Problem>
      ) : (
        <p role="status" className="m-0 text-[13px] text-muted-foreground">
          {words.loadingCanUse}
        </p>
      )}
      {props.problem && (
        <Problem title={props.problem.title}>{props.problem.reason}</Problem>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={props.onCancel}>
          {shell.cancel}
        </Button>
        <Button type="submit" disabled={!canContinue}>
          {words.continue}
        </Button>
      </DialogFooter>
    </form>
  );
}

// What's on, then what's off, each the core's areas first and then each
// app's items under its name. It scrolls, and the buttons stay in view.
function CanUseList(props: { apps: readonly AppInfo[]; canUse: AiCanUse }) {
  const { language, words } = useWords(agentsWords);
  const group = (isOn: boolean) => {
    const areas = props.canUse.areas
      .filter((area) => area.on === isOn)
      .map((area) => ({
        id: area.id,
        title: permissionWords(language, area.id).title,
      }));
    const apps = props.apps.flatMap((app) => {
      const { actions, information } = offersByGroup(
        offersOf(props.canUse, app.id),
      );
      const offers = [...actions, ...information].filter(
        (offer) => offer.on === isOn,
      );
      return offers.length ? [{ app, offers }] : [];
    });
    if (areas.length === 0 && apps.length === 0) return null;
    const items = (
      entries: readonly { id: string; title: string; detail?: string }[],
    ) =>
      entries.length > 0 && (
        <ul
          className={`m-0 flex list-none flex-col gap-1 p-0 text-sm font-medium ${isOn ? "" : "text-muted-foreground"}`}
        >
          {entries.map(({ id, title, detail }) => (
            <li key={id}>
              {title}
              {detail && (
                <span className="block text-[13px] text-muted-foreground">
                  {detail}.
                </span>
              )}
            </li>
          ))}
        </ul>
      );
    return (
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-[13px] font-semibold text-muted-foreground">
          {isOn ? words.on : words.offUntil}
        </h3>
        {items(areas)}
        {apps.map(({ app, offers }) => (
          <div key={app.id} className="flex flex-col gap-1">
            <h4 className="m-0 text-[13px] font-semibold">{app.name}</h4>
            {items(
              offers.map((offer) => ({
                id: offer.id,
                title: offer.title,
                detail: isOn
                  ? missingWords(language, offer, props.canUse.offers)?.text
                  : undefined,
              })),
            )}
          </div>
        ))}
      </div>
    );
  };
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={words.canUseList}
      className="flex max-h-[min(22rem,40vh)] flex-col gap-4 overflow-y-auto rounded-md bg-card px-3.5 py-3 text-card-foreground"
    >
      {group(true)}
      {group(false)}
    </div>
  );
}

// The prompt to paste into the agent, or the command to run by hand, while
// the sheet waits for the agent to connect.
function PromptStep(props: {
  step: Extract<Step, { kind: "prompt" }>;
  onByHand: (byHand: boolean) => void;
  onDone: () => void;
}) {
  const { step } = props;
  const { language, words } = useWords(agentsWords);
  const shell = useWords(shellWords).words;
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const shown = useRef<HTMLParagraphElement>(null);
  const text = step.byHand
    ? agentSetupCommand(step.code)
    : promptText(language, step.code);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      // Where the clipboard is out of reach, the words are selected to copy
      // by hand.
      setCopyFailed(true);
      const selection = window.getSelection();
      if (shown.current && selection) {
        selection.selectAllChildren(shown.current);
      }
    }
  };

  const copyLabel = step.byHand ? words.copyCommand : words.copyPrompt;
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {step.byHand ? words.byHand : words.connect(step.name)}
        </DialogTitle>
        <DialogDescription>
          {step.byHand ? words.byHandAbout : words.promptAbout}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <p
          ref={shown}
          className={`m-0 rounded-md bg-card px-4 py-3.5 text-card-foreground [overflow-wrap:anywhere] select-text ${step.byHand ? "font-mono text-[13px] leading-5" : "text-sm leading-[21px]"}`}
        >
          {text}
        </p>
        <span className="text-[13px] leading-[18px] text-muted-foreground">
          {step.byHand
            ? words.byHandExpires(setupMinutes)
            : words.promptExpires(setupMinutes)}
        </span>
        {copyFailed && (
          <Problem
            title={step.byHand ? words.commandNotCopied : words.promptNotCopied}
          >
            {words.selected}
          </Problem>
        )}
      </div>
      <p
        role="status"
        className="m-0 flex items-center gap-2 text-[13px] font-medium text-muted-foreground"
      >
        <LoaderCircle
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin"
        />
        {words.waiting(step.name)}
      </p>
      <DialogFooter>
        {step.byHand ? (
          <Button variant="outline" onClick={() => props.onByHand(false)}>
            {shell.back}
          </Button>
        ) : (
          <>
            <Button
              variant="link"
              size="inline"
              className="sm:me-auto sm:self-center"
              onClick={() => props.onByHand(true)}
            >
              {words.byHand}
            </Button>
            <Button variant="outline" onClick={props.onDone}>
              {shell.done}
            </Button>
          </>
        )}
        <Button autoFocus onClick={() => void copy()}>
          <Copy data-icon="inline-start" aria-hidden="true" />
          {copied ? words.copied : copyLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
