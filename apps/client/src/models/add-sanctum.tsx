import type {
  AppInfo,
  AvailableApp,
  ModelChoice,
  ModelProblem,
  ModelSourceLook,
} from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  addProblemOf,
  AppSize,
  Asks,
  shortfallWords,
  useShortfallFix,
} from "../add-app-sheet";
import { AppIcon } from "../app-icon";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { shellWords } from "../shell-words";
import type { AddSourceResponse } from "./data";
import { problemText, sizeText } from "./sentences";
import { modelsWords } from "./words";

// Adding Ollama on Sanctum as a source, in the Add sheet: the Ollama app
// added here when the home hasn't it, with what it needs; while it has no
// model, a way to its page to download one; then a choice of the models it
// has. Nothing opens over the sheet.

export const ollamaAppId = "sanctum.ollama";

type Phase =
  | { kind: "looking" }
  | { kind: "add"; app: AvailableApp | undefined }
  | { kind: "noModel" }
  | { kind: "unavailable"; problem: ModelProblem }
  | { kind: "choose"; models: ModelChoice[] };

const help = "m-0 text-[13px] leading-[18px] text-muted-foreground";
const choice =
  "flex cursor-pointer items-start gap-3 rounded-md border-2 border-transparent bg-card px-4 py-3 has-checked:border-primary has-checked:bg-background has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

export function AddSanctum(props: {
  apps: readonly AppInfo[];
  onBack: () => void;
  onAdded: (info: AddSourceResponse) => void;
  onAppAdded: (app: AppInfo) => void;
  // Closes the sheet and opens Ollama's page.
  onOpenOllama?: () => void;
  // Closes the sheet, as on the way to what keeps Ollama from being added.
  onClose: () => void;
  // A request under way, which closing the sheet waits for.
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  const hasOllama = props.apps.some((app) => app.id === ollamaAppId);
  const [phase, setPhase] = useState<Phase>({ kind: "looking" });
  const [model, setModel] = useState("");
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const { busy, onBusy } = props;
  const offered = phase.kind === "add" ? phase.app : undefined;
  const [short] = offered?.shortfalls ?? [];
  const blocked =
    short &&
    offered &&
    shortfallWords(language, short, offered.name, props.apps);
  const fix = blocked?.fix;
  const toFix = useShortfallFix(fix, () => {
    props.onClose();
    return true;
  });
  // Ollama added here has no model yet, and may not answer while its image
  // downloads: the sheet stays on the step to download one.
  const isAddedHere = useRef(false);

  useEffect(() => {
    if (isAddedHere.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    setPhase({ kind: "looking" });
    const look = async () => {
      if (!hasOllama) {
        const list = await coreJson<AvailableApp[]>("/api/apps/available", {
          signal,
        })
          .then((each) => (Array.isArray(each) ? each : []))
          .catch(() => []);
        if (!signal.aborted) {
          setPhase({
            kind: "add",
            app: list.find((app) => app.id === ollamaAppId),
          });
        }
        return;
      }
      const answer = await coreJson<ModelSourceLook>("/api/models/look", {
        method: "POST",
        signal,
        json: { kind: "sanctum" },
      }).catch(() => undefined);
      if (signal.aborted) return;
      if (!answer?.found) {
        setPhase({
          kind: "unavailable",
          problem: answer?.problem ?? "unreachable",
        });
      } else if (answer.models.length > 0) {
        setPhase({ kind: "choose", models: answer.models });
        setModel(answer.models[0]!.id);
      } else {
        setPhase({ kind: "noModel" });
      }
    };
    void look();
    return () => controller.abort();
  }, [hasOllama]);

  const addOllama = async () => {
    if (phase.kind !== "add" || !phase.app || busy) return;
    const { app } = phase;
    onBusy(true);
    setProblem(undefined);
    try {
      const added = await coreJson<AppInfo>("/api/apps/add", {
        method: "POST",
        json: { id: app.id, version: app.version },
      });
      isAddedHere.current = true;
      props.onAppAdded(added);
      setPhase({ kind: "noModel" });
    } catch (error) {
      setProblem(addProblemOf(language, error, app));
    } finally {
      onBusy(false);
    }
  };

  const addSource = async (event: FormEvent) => {
    event.preventDefault();
    if (phase.kind !== "choose" || !model || busy) return;
    onBusy(true);
    setProblem(undefined);
    try {
      props.onAdded(
        await coreJson<AddSourceResponse>("/api/models/sources", {
          method: "POST",
          json: { kind: "sanctum", model },
        }),
      );
    } catch (error) {
      setProblem({
        title: words.couldntAdd(
          phase.models.find((each) => each.id === model)?.name ?? model,
        ),
        reason: problemReason(language, error),
      });
      onBusy(false);
    }
  };

  const title = <DialogTitle>{words.places.sanctum}</DialogTitle>;
  const problemLine = problem && (
    <Problem title={problem.title}>{problem.reason}</Problem>
  );
  const back = (
    <Button
      type="button"
      variant="outline"
      disabled={busy}
      onClick={props.onBack}
    >
      {shell.back}
    </Button>
  );

  if (phase.kind === "looking") {
    return (
      <div lang={language} className="flex flex-col gap-5">
        <DialogHeader>
          {title}
          <DialogDescription>{words.lookingForOllama}</DialogDescription>
        </DialogHeader>
        <DialogFooter>{back}</DialogFooter>
      </div>
    );
  }

  if (phase.kind === "add") {
    const { app } = phase;
    return (
      <div lang={language} className="flex flex-col gap-5">
        <DialogHeader>
          {blocked ? <DialogTitle>{blocked.title}</DialogTitle> : title}
          <DialogDescription>
            {blocked?.line ?? words.addOllamaFirst}
          </DialogDescription>
        </DialogHeader>
        {app ? (
          <>
            <div className="flex items-center gap-3 rounded-md bg-card px-4 py-3">
              {app.icon && (
                <AppIcon appId={app.id} icon={app.icon} className="size-10" />
              )}
              <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
                <span className="text-sm font-medium">{app.name}</span>
                {app.summary && (
                  <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                    {app.summary}
                  </span>
                )}
              </span>
            </div>
            {!blocked && (
              <Asks
                requests={app.requests.filter((request) => request.needed)}
                compact
              />
            )}
          </>
        ) : (
          <p className={help}>{words.cantAddOllama}</p>
        )}
        {problemLine}
        {app && (
          <div className="grid grid-cols-2 gap-2">
            <AppSize app={app} />
          </div>
        )}
        <DialogFooter>
          {back}
          {fix && toFix ? (
            <Button type="button" disabled={busy} onClick={() => void toFix()}>
              {fix.label}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={!app || !!blocked || busy}
              onClick={() => void addOllama()}
            >
              {words.addOllama}
            </Button>
          )}
        </DialogFooter>
      </div>
    );
  }

  if (phase.kind === "noModel" || phase.kind === "unavailable") {
    const isUnavailable = phase.kind === "unavailable";
    return (
      <div lang={language} className="flex flex-col gap-5">
        <DialogHeader>
          {title}
          <DialogDescription>
            {isUnavailable ? words.ollamaIsAdded : words.goToOllama}
          </DialogDescription>
        </DialogHeader>
        {isUnavailable ? (
          <Problem title={words.ollamaDidntLoad}>
            {problemText(language, phase.problem, { kind: "sanctum" })}
          </Problem>
        ) : (
          <p
            role="status"
            className="m-0 flex items-center gap-2 text-sm font-medium"
          >
            <Check aria-hidden="true" className="size-4 text-(--leaf-text)" />
            {words.ollamaAdded}
          </p>
        )}
        <DialogFooter>
          {back}
          {props.onOpenOllama && (
            <Button type="button" onClick={props.onOpenOllama} disabled={busy}>
              {words.openOllama}
            </Button>
          )}
        </DialogFooter>
      </div>
    );
  }

  return (
    <form lang={language} className="flex flex-col gap-5" onSubmit={addSource}>
      <DialogHeader>
        {title}
        <DialogDescription>{words.chooseAModel}</DialogDescription>
      </DialogHeader>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="sr-only">{words.model}</legend>
        {phase.models.map((each) => (
          <label key={each.id} className={choice}>
            <input
              type="radio"
              name="sanctum-model"
              checked={model === each.id}
              disabled={busy}
              onChange={() => setModel(each.id)}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="flex flex-col gap-0.5 leading-tight">
              <span className="text-sm font-medium">{each.name}</span>
              <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                {each.size
                  ? `${each.id} · ${sizeText(language, each.size)}`
                  : each.id}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {props.onOpenOllama && (
        <p className={help}>
          {words.downloadOn.before}
          <Button
            type="button"
            variant="link"
            size="inline"
            onClick={props.onOpenOllama}
            disabled={busy}
          >
            {words.downloadOn.link}
          </Button>
          {words.downloadOn.after}
        </p>
      )}
      {problemLine}
      <DialogFooter>
        {back}
        <Button type="submit" disabled={busy || !model}>
          {words.addAndCheck}
        </Button>
      </DialogFooter>
    </form>
  );
}
