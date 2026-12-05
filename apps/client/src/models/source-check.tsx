import type {
  Language,
  ModelCheck,
  ModelChoice,
  ModelSourceInfo,
  ModelSourceLook,
} from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import {
  Check,
  Circle,
  CircleAlert,
  CircleCheck,
  Cpu,
  Globe,
  Laptop,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { useAuthAttempt } from "../auth/use-auth-attempt";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { shellWords } from "../shell-words";
import type { ModelsResponse } from "./data";
import { ModelPicker } from "./model-picker";
import { checkProblemText, otherName, ownName, problemText } from "./sentences";
import { modelsWords } from "./words";

// A source's check, followed in the dialog that started it: adding a source,
// changing its model or key, switching to it or checking it again asks the
// model a short question, which the page's answers follow until it ends.
// Each step stays on screen for at least two seconds, so the household sees
// that it's checked, however fast the answer. It ends on how it went, in one
// line of facts, and what's left to do: Done, a switch while another source
// is in use, Check again when it didn't answer, or another model when it
// answered without the tool.

type Shown = { kind: "check" } | { kind: "choose" };
type CheckAction = "check" | "use";
type DoneStepKey =
  "addedToSources" | "keyReplaced" | "modelChanged" | "nowInUse";
// The steps shown while a check runs, and after it until each has had its
// time on screen.
type Step = "idle" | "asking" | "seeing" | "done";

const stepMs = 2_000;

const help = "m-0 text-[13px] leading-[18px] font-medium text-muted-foreground";

/** What a check found, in one line: "Answered in 1.0 s · used 169 tokens". */
export function factsText(language: Language, check: ModelCheck) {
  const words = modelsWords[language].facts;
  const ms = check.outcome !== "failed" ? check.firstWordMs : undefined;
  if (ms !== undefined) {
    return check.tokens ? words.both(ms, check.tokens) : words.answered(ms);
  }
  return check.tokens ? words.used(check.tokens) : undefined;
}

/** Whether the source runs in the home, where a first answer can wait for the model to load. */
const inHome = (source: ModelSourceInfo) =>
  source.kind === "sanctum" || source.kind === "computer";

// Asking stays on screen for at least two seconds each time a check starts.
// Only a check that got an answer shows the tool step.
function useSteps(running: boolean, answered: boolean) {
  const [wasRunning, setWasRunning] = useState(running);
  const [progress, setProgress] = useState<{ step: Step; elapsed?: boolean }>({
    step: running ? "asking" : "idle",
  });
  if (wasRunning !== running) {
    setWasRunning(running);
    if (running) setProgress({ step: "asking" });
  }
  if (progress.step === "asking" && progress.elapsed && !running) {
    setProgress({ step: answered ? "seeing" : "done" });
  }
  useEffect(() => {
    if (
      progress.elapsed ||
      (progress.step !== "asking" && progress.step !== "seeing")
    )
      return;
    const timer = setTimeout(() => {
      setProgress(
        progress.step === "asking"
          ? { step: "asking", elapsed: true }
          : { step: "done" },
      );
    }, stepMs);
    return () => clearTimeout(timer);
  }, [progress]);
  return progress.step;
}

export function SourceCheck(props: {
  source: ModelSourceInfo | undefined;
  // The source in use, when it's another one.
  inUse: ModelSourceInfo | undefined;
  // What was done before the check, such as "Added to your sources";
  // nothing when the check is all there is.
  done?: DoneStepKey;
  onClose: () => void;
  onChanged: (info: ModelsResponse) => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  const { source } = props;
  const check = source?.check;
  const [shown, setShown] = useState<Shown>({ kind: "check" });
  const [acting, setActing] = useState(false);
  // The action that didn't go through, and why.
  const [failed, setFailed] = useState<{
    action: CheckAction;
    error: unknown;
  }>();
  // What was done before the check that's under way: the dialog's own
  // change, or a switch; Check again has nothing before it.
  const [done, setDone] = useState(props.done);
  const step = useSteps(
    !!source?.checking,
    !!check && check.outcome !== "failed",
  );

  // The switch and Check again answer with the whole list, as the page's
  // own buttons do.
  const act = async (action: CheckAction) => {
    if (acting || !source) return;
    setActing(true);
    setFailed(undefined);
    try {
      const info = await coreJson<ModelsResponse>(
        `/api/models/sources/${source.id}/${action}`,
        { method: "POST", signal: AbortSignal.timeout(10_000) },
      );
      setDone(action === "use" ? "nowInUse" : undefined);
      props.onChanged(info);
    } catch (error) {
      setFailed({ action, error });
    } finally {
      setActing(false);
    }
  };

  if (!source) {
    return (
      <Result
        title={words.sourceRemoved}
        footer={<Button onClick={props.onClose}>{shell.done}</Button>}
      />
    );
  }

  if (shown.kind === "choose") {
    return (
      <ChooseModel
        source={source}
        onBack={() => setShown({ kind: "check" })}
        onChanged={(info) => {
          props.onChanged(info);
          setShown({ kind: "check" });
        }}
      />
    );
  }

  // One name throughout, with its maker where another model shares it.
  const name = ownName(source, props.inUse);
  if (source.checking || step === "asking" || step === "seeing") {
    const isSeeing = step === "seeing";
    return (
      <Result
        // What's being checked, as its row shows it; the step below turns.
        badge={<SourceIcon source={source} />}
        title={words.checkingSource(name)}
        footer={
          <Button variant="outline" onClick={props.onClose}>
            {shell.close}
          </Button>
        }
      >
        <ol
          aria-label={words.steps}
          className="m-0 flex w-full list-none flex-col gap-2 rounded-md bg-card px-4 py-3 text-start text-sm font-medium"
        >
          {done && <DoneStep>{words[done]}</DoneStep>}
          {isSeeing ? (
            <DoneStep>{words.asked}</DoneStep>
          ) : (
            <CurrentStep>{words.asking}</CurrentStep>
          )}
          {isSeeing ? (
            <CurrentStep>{words.seeing}</CurrentStep>
          ) : (
            <li className="flex items-center gap-2.5 text-muted-foreground">
              <Circle aria-hidden="true" className="size-4 opacity-70" />
              {words.seeing}
            </li>
          )}
        </ol>
        {source.checking && (
          <p className={help}>
            {inHome(source) ? words.carriesOn.home : words.carriesOn.provider}
          </p>
        )}
      </Result>
    );
  }

  const facts = check && factsText(language, check);

  if (!check || check.outcome === "failed") {
    return (
      <Result
        badge={<CircleAlert className="size-6.5 text-destructive" />}
        title={check ? words.didntAnswer(name) : words.didntFinish}
        line={
          check
            ? checkProblemText(language, check.problem ?? "answer", source)
            : words.newCheck
        }
        facts={facts}
        problem={
          failed?.action === "check"
            ? {
                title: words.didntStart,
                reason: problemReason(language, failed.error),
              }
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={props.onClose}>
              {shell.done}
            </Button>
            <Button disabled={acting} onClick={() => void act("check")}>
              {words.checkAgain}
            </Button>
          </>
        }
      />
    );
  }

  if (check.outcome === "noTool") {
    return (
      <Result
        badge={<TriangleAlert className="size-6 text-(--sun-text)" />}
        title={words.mayNotAct(name)}
        line={words.noToolLine}
        facts={facts}
        footer={
          <>
            <Button variant="outline" onClick={props.onClose}>
              {words.keepIt}
            </Button>
            <Button onClick={() => setShown({ kind: "choose" })}>
              {words.chooseAnother}
            </Button>
          </>
        }
      />
    );
  }

  return (
    <Result
      badge={<CircleCheck className="size-6.5 text-(--leaf-text)" />}
      title={words.ready(name)}
      line={
        source.inUse
          ? words.nowYours
          : props.inUse
            ? words.stillUses(otherName(language, props.inUse, source))
            : words.noneInUse
      }
      facts={facts}
      problem={
        !source.inUse && failed?.action === "use"
          ? {
              title: words.didntSwitch(name),
              reason: problemReason(language, failed.error),
            }
          : undefined
      }
      footer={
        <>
          {!source.inUse && (
            <div className="grid min-w-0 grid-cols-1">
              <Button
                variant="outline"
                disabled={acting}
                onClick={() => void act("use")}
              >
                <span className="truncate">{words.switchTo(name)}</span>
              </Button>
            </div>
          )}
          <Button onClick={props.onClose}>{shell.done}</Button>
        </>
      }
    />
  );
}

function DoneStep(props: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <Check aria-hidden="true" className="size-4 text-(--leaf-text)" />
      {props.children}
    </li>
  );
}

/**
 * A source's icon, as its row and its check show it. A provider is a globe,
 * since the cloud marks Cloud in the line under its name.
 */
export function sourceIconOf(source: ModelSourceInfo) {
  return source.kind === "sanctum"
    ? Cpu
    : source.kind === "computer"
      ? Laptop
      : Globe;
}

function SourceIcon(props: { source: ModelSourceInfo }) {
  const Icon = sourceIconOf(props.source);
  return <Icon className="size-6" />;
}

function CurrentStep(props: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5" aria-current="step">
      {/* The step under way turns; still under Reduce motion. */}
      <LoaderCircle
        aria-hidden="true"
        className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
      />
      {props.children}
    </li>
  );
}

function Result(props: {
  badge?: ReactNode;
  title: string;
  // Where things stand, in one line.
  line?: string;
  // What the check found, in a quieter one.
  facts?: string;
  children?: ReactNode;
  problem?: { title: string; reason: string };
  footer: ReactNode;
}) {
  const language = useWords(modelsWords).language;
  return (
    <div lang={language} className="flex min-w-0 flex-col gap-6">
      <div
        role="status"
        className="flex flex-col items-center gap-3.5 pt-3 text-center"
      >
        {props.badge && (
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-lg bg-foreground/8"
          >
            {props.badge}
          </span>
        )}
        <DialogHeader className="items-center gap-1.5 text-center">
          <DialogTitle className="text-[17px] leading-6 text-balance wrap-anywhere">
            {props.title}
          </DialogTitle>
          {props.line && (
            <DialogDescription className="text-sm text-pretty wrap-anywhere text-foreground">
              {props.line}
            </DialogDescription>
          )}
          {props.facts && (
            <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
              {props.facts}
            </p>
          )}
        </DialogHeader>
        {props.children}
      </div>
      {props.problem && (
        <Problem title={props.problem.title}>{props.problem.reason}</Problem>
      )}
      <DialogFooter>{props.footer}</DialogFooter>
    </div>
  );
}

// Another model for a source that answered without the tool: its list,
// asked for again, and the change, which checks it again.
function ChooseModel(props: {
  source: ModelSourceInfo;
  onBack: () => void;
  onChanged: (info: ModelsResponse) => void;
}) {
  // The source as the result had it: the page's answers keep coming while
  // this is open.
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  const [source] = useState(props.source);
  const [models, setModels] = useState<ModelChoice[]>();
  const [model, setModel] = useState("");
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [working, setWorking] = useState(false);
  const { start, cancel } = useAuthAttempt();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void coreJson<ModelSourceLook>(`/api/models/sources/${source.id}/models`, {
      signal,
    })
      .then((look) => {
        if (signal.aborted) return;
        if (!look.found)
          setProblem({
            title: words.modelsDidntLoad,
            reason: problemText(language, look.problem, source),
          });
        else setModels(look.models.filter((each) => each.id !== source.model));
      })
      .catch((error: unknown) => {
        if (!signal.aborted)
          setProblem({
            title: words.modelsDidntLoad,
            reason: problemReason(language, error),
          });
      });
    return () => {
      controller.abort();
      cancel();
    };
  }, [source, cancel]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!model || working) return;
    const signal = start();
    setWorking(true);
    setProblem(undefined);
    try {
      const info = await coreJson<ModelsResponse>(
        `/api/models/sources/${source.id}`,
        { method: "PATCH", signal, json: { model } },
      );
      signal.throwIfAborted();
      props.onChanged(info);
    } catch (error) {
      if (signal.aborted) return;
      setProblem({
        title: words.modelNotChanged,
        reason:
          (error as { status?: number }).status === 404
            ? problemText(language, "model", source)
            : problemReason(language, error),
      });
      setWorking(false);
    }
  };

  return (
    <form lang={language} onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{words.chooseAnother}</DialogTitle>
        <DialogDescription>
          {source.kind === "computer" || source.kind === "sanctum"
            ? words.chooseToolModel
            : words.checkCost}
        </DialogDescription>
      </DialogHeader>
      {models && models.length > 0 && (
        <ModelPicker
          aria-label={words.model}
          models={models}
          value={model}
          onChange={setModel}
          disabled={working}
        />
      )}
      {models?.length === 0 && (
        <p className={help}>
          {source.kind === "computer" || source.kind === "sanctum"
            ? words.noOther[source.kind]
            : words.noOther.provider}
        </p>
      )}
      {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={working}
          onClick={props.onBack}
        >
          {shell.back}
        </Button>
        <Button type="submit" disabled={!model || working}>
          {words.changeAndCheck}
        </Button>
      </DialogFooter>
    </form>
  );
}
