import type {
  ModelChoice,
  ModelSourceInfo,
  ModelSourceLook,
} from "@meetsanctum/app-sdk";
import {
  Button,
  FieldProblem,
  Input,
  Problem,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useAuthAttempt } from "../auth/use-auth-attempt";
import {
  Dialog,
  DialogContent,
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
import { problemText, sourceName } from "./sentences";
import { SourceCheck } from "./source-check";
import { modelsWords } from "./words";

// Checking a source again, renaming a computer, changing a source's model or
// a provider's key, or removing a source after saying what that does. A
// check, and the check a new model or key runs, is followed to its result.

export type Editing = {
  action: "check" | "rename" | "model" | "key" | "remove";
  source: ModelSourceInfo;
  trigger: HTMLButtonElement | null;
};

export function EditSource(props: {
  editing?: Editing;
  // The home's sources as the page has them, for the check a change runs.
  info: ModelsResponse;
  onClose: () => void;
  onDone: (info: ModelsResponse) => void;
  onFocusFallback: () => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  // What the dialog showed stays while it closes.
  const last = useRef<Editing>(undefined);
  if (props.editing) last.current = props.editing;
  const editing = last.current;
  const source = editing?.source;
  const [text, setText] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<ModelChoice[]>();
  const [problem, setProblem] = useState<
    | { kind: "key-refusal"; reason: string }
    | { kind: "failure"; title: string; reason: string }
  >();
  // A source that lists no models has nothing to choose from.
  const [noModels, setNoModels] = useState(false);
  const [working, setWorking] = useState(false);
  const wasRemoved = useRef(false);
  // A new model or key is checked: the dialog follows it to its result.
  const [checked, setChecked] = useState<string>();
  const { start, cancel } = useAuthAttempt();
  const { onDone } = props;
  const action = editing?.action;

  useEffect(() => {
    cancel();
    if (props.editing) wasRemoved.current = false;
    setText(
      props.editing?.action === "rename"
        ? (props.editing.source.computer ?? "")
        : "",
    );
    setModel(props.editing?.source.model ?? "");
    setModels(undefined);
    setProblem(undefined);
    setNoModels(false);
    setWorking(false);
    setChecked(undefined);
    const opened = props.editing;
    if (opened?.action === "check") {
      // Asked at once: the dialog follows the check from its start.
      // It gives up after ten seconds, as the page's other actions do, so
      // the dialog never waits on a core that doesn't answer.
      const controller = new AbortController();
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(10_000),
      ]);
      setWorking(true);
      void coreJson<ModelsResponse>(
        `/api/models/sources/${opened.source.id}/check`,
        { method: "POST", signal },
      )
        .then((info) => {
          if (controller.signal.aborted) return;
          onDone(info);
          setWorking(false);
          setChecked(opened.source.id);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setWorking(false);
          setProblem({
            kind: "failure",
            title: words.didntStart,
            reason: problemReason(language, error),
          });
        });
      return () => controller.abort();
    }
    if (opened?.action !== "model") return;
    // Listed again, as a model may have been pulled since; a provider's
    // list needs its key, which only the core holds.
    const controller = new AbortController();
    const { signal } = controller;
    void coreJson<ModelSourceLook>(
      `/api/models/sources/${opened.source.id}/models`,
      { signal },
    )
      .then((look) => {
        if (signal.aborted) return;
        if (!look.found) {
          setProblem({
            kind: "failure",
            title: words.modelsDidntLoad,
            reason: problemText(language, look.problem, opened.source),
          });
        } else if (look.models.length === 0) {
          setNoModels(true);
        } else {
          setModels(look.models);
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted)
          setProblem({
            kind: "failure",
            title: words.modelsDidntLoad,
            reason: problemReason(language, error),
          });
      });
    return () => controller.abort();
  }, [props.editing, cancel, onDone]);

  const close = () => {
    cancel();
    props.onClose();
  };

  const canSave =
    action === "remove" ||
    (action === "rename" && text.trim() !== "") ||
    (action === "key" && text.trim().length >= 8) ||
    (action === "model" && model !== "" && model !== source?.model);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !source || working || !canSave) return;
    const signal = start();
    setWorking(true);
    setProblem(undefined);
    const path = `/api/models/sources/${source.id}`;
    try {
      const info = await coreJson<ModelsResponse>(path, {
        method: action === "remove" ? "DELETE" : "PATCH",
        signal,
        ...(action === "remove"
          ? {}
          : {
              json:
                action === "rename"
                  ? { computer: text.trim() }
                  : action === "key"
                    ? { key: text.trim() }
                    : { model },
            }),
      });
      signal.throwIfAborted();
      wasRemoved.current = action === "remove";
      props.onDone(info);
      if (action === "model" || action === "key") {
        setWorking(false);
        setChecked(source.id);
      } else {
        props.onClose();
      }
    } catch (error) {
      if (signal.aborted) return;
      const status = (error as { status?: number }).status;
      setProblem(
        action === "key" && status === 403
          ? {
              kind: "key-refusal",
              reason: problemText(language, "key", source),
            }
          : {
              kind: "failure",
              title:
                action === "rename"
                  ? shell.notRenamed(source.computer ?? name)
                  : action === "key"
                    ? words.keyNotReplaced
                    : action === "model"
                      ? words.modelNotChanged
                      : words.notRemoved(name),
              reason:
                action === "model" && status === 404
                  ? problemText(language, "model", source)
                  : problemReason(language, error),
            },
      );
      setWorking(false);
    }
  };

  const name = source ? sourceName(language, source) : "";
  const title =
    action === "check"
      ? words.checkAgain
      : action === "rename"
        ? words.renameThis
        : action === "model"
          ? words.changeModel
          : action === "key"
            ? words.replaceKey
            : action === "remove"
              ? words.removeSource(name)
              : "";
  return (
    <Dialog
      open={!!props.editing}
      onOpenChange={(open) => {
        if (!open && !working) close();
      }}
    >
      <DialogContent
        lang={language}
        showCloseButton={action !== "remove"}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!wasRemoved.current && editing?.trigger?.isConnected)
            editing.trigger.focus();
          else props.onFocusFallback();
        }}
      >
        {checked || (action === "check" && working && source) ? (
          <SourceCheck
            source={
              checked
                ? props.info.sources.find((each) => each.id === checked)
                : source && { ...source, checking: true }
            }
            inUse={props.info.sources.find(
              (each) => each.inUse && each.id !== source?.id,
            )}
            done={
              action === "key"
                ? words.keyReplaced
                : action === "model"
                  ? words.modelChanged
                  : undefined
            }
            onClose={close}
            onChanged={props.onDone}
          />
        ) : action === "check" ? (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{words.checkAgain}</DialogTitle>
            </DialogHeader>
            {problem?.kind === "failure" && (
              <Problem title={problem.title}>{problem.reason}</Problem>
            )}
            <DialogFooter>
              <Button onClick={close}>{shell.done}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {action === "rename" && words.nameShows}
                {action === "model" &&
                  (source?.kind === "sanctum" || source?.kind === "computer"
                    ? words.modelsIn[source.kind]
                    : words.modelsIn.provider)}
                {action === "key" && words.newKey}
                {action === "remove" &&
                  (source?.inUse ? words.removeInUse : words.removeOther)}
              </DialogDescription>
            </DialogHeader>
            {action === "rename" && (
              <Input
                aria-label={words.computer}
                value={text}
                maxLength={64}
                disabled={working}
                onChange={(event) => setText(event.target.value)}
                required
                autoFocus
              />
            )}
            {action === "key" && (
              <Input
                aria-label={words.apiKey}
                type="password"
                autoComplete="off"
                value={text}
                maxLength={512}
                disabled={working}
                onChange={(event) => {
                  setText(event.target.value);
                  if (problem?.kind === "key-refusal") setProblem(undefined);
                }}
                required
                autoFocus
                aria-invalid={problem?.kind === "key-refusal"}
              />
            )}
            {problem?.kind === "key-refusal" && (
              <FieldProblem>{problem.reason}</FieldProblem>
            )}
            {action === "model" && models && (
              <ModelPicker
                aria-label={words.model}
                models={models}
                value={model}
                onChange={setModel}
                disabled={working}
              />
            )}
            {action === "model" && noModels && (
              <p className="m-0 text-sm text-muted-foreground">
                {words.noModels}
              </p>
            )}
            {problem?.kind === "failure" && (
              <Problem title={problem.title}>{problem.reason}</Problem>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                autoFocus={action === "remove"}
                disabled={working}
                onClick={close}
              >
                {shell.cancel}
              </Button>
              <Button
                type="submit"
                variant={action === "remove" ? "destructive" : "default"}
                disabled={working || !canSave}
              >
                {action === "remove" ? words.remove : shell.save}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
