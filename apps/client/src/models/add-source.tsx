import {
  modelProviders,
  type ModelChoice,
  type ModelProblem,
  type ModelProvider,
  type ModelSourceLook,
  type AppInfo,
} from "@meetsanctum/app-sdk";
import {
  Button,
  FieldProblem,
  Input,
  Problem,
  SegmentedControl,
  useWords,
} from "@meetsanctum/ui-sdk";
import { CircleCheck } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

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
import { AddSanctum, ollamaAppId } from "./add-sanctum";
import type { AddSourceResponse, ModelsResponse } from "./data";
import { LocalOrCloudLine } from "./local-or-cloud";
import { ModelPicker } from "./model-picker";
import { SourceCheck } from "./source-check";
import {
  availablePlaces,
  placeDetail,
  placeLocalOrCloud,
  problemText,
  providerNames,
  type Place,
} from "./sentences";
import { modelsWords } from "./words";

// Adding a source of the home's AI model: first where it runs, then Ollama
// on Sanctum (add-sanctum.tsx), a computer's address, which Sanctum looks at
// for Ollama and its models, or a provider's key, which Sanctum checks and
// lists the models of. Adding it runs a check, which the dialog follows to
// its result (source-check.tsx), with the tokens it used.

type Where = Place;
type Found = { models: ModelChoice[]; address?: string };
type Refusal =
  | { problem: ModelProblem; kind: "computer" | ModelProvider; address: string }
  | { problem: "empty"; kind: "computer" | ModelProvider };

const help = "m-0 text-[13px] leading-[18px] text-muted-foreground";
const fieldLabel = "text-[13px] font-medium";
const cardLine =
  "m-0 text-[13px] leading-[18px] font-medium text-muted-foreground";
const choice =
  "flex cursor-pointer items-start gap-3 rounded-md border-2 border-transparent bg-card px-4 py-3 has-checked:border-primary has-checked:bg-background has-focus-visible:ring-3 has-focus-visible:ring-ring/50";
const providerOptions = modelProviders.map((value) => ({
  value,
  label: providerNames[value],
}));

export function AddSource(props: {
  open: boolean;
  // The home's sources as the page has them, which its answers keep up to
  // date while a check runs.
  info: ModelsResponse;
  onOpenChange: (open: boolean) => void;
  onAdded: (info: ModelsResponse) => void;
  onCloseAutoFocus: () => void;
  // The home's apps, as the shell has them, for whether Ollama is there.
  apps: readonly AppInfo[];
  supportsSanctum: boolean;
  // Where to start, when the page already asked where it runs; otherwise
  // the dialog asks first.
  start?: Where;
  onAppAdded?: (app: AppInfo) => void;
  // Opens an app's page, as Ollama's.
  onOpenApp?: (appId: string) => void;
}) {
  const { language, words } = useWords(modelsWords);
  const { words: shell } = useWords(shellWords);
  const [step, setStep] = useState<"where" | Where>("where");
  const places = availablePlaces(props.supportsSanctum);
  const defaultSource = places[0];
  const [where, setWhere] = useState<Where>(defaultSource);
  const [address, setAddress] = useState("");
  const [computer, setComputer] = useState("");
  const [provider, setProvider] = useState<ModelProvider>("openrouter");
  const [key, setKey] = useState("");
  const [found, setFound] = useState<Found>();
  const [model, setModel] = useState("");
  // What a Check found at the address or key, said under its field.
  const [refused, setRefused] = useState<Refusal>();
  // A check or an add that didn't reach its end.
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [looking, setLooking] = useState(false);
  const [adding, setAdding] = useState(false);
  // The source just added, whose check the dialog follows.
  const [added, setAdded] = useState<string>();
  const { start, cancel } = useAuthAttempt();
  const canAdd =
    model !== "" &&
    found?.models.some((choice) => choice.id === model) === true;
  const ids = {
    address: useId(),
    computer: useId(),
    key: useId(),
    model: useId(),
  };

  useEffect(() => {
    if (!props.open) return;
    cancel();
    setStep(props.start ?? "where");
    setWhere(props.start ?? defaultSource);
    setAddress("");
    setComputer("");
    setProvider("openrouter");
    setKey("");
    setFound(undefined);
    setModel("");
    setRefused(undefined);
    setProblem(undefined);
    setLooking(false);
    setAdding(false);
    setAdded(undefined);
  }, [props.open, props.start, defaultSource, cancel]);

  // What was found is for what was typed: typing again asks again.
  const forget = () => {
    cancel();
    setFound(undefined);
    setModel("");
    setRefused(undefined);
    setProblem(undefined);
    setLooking(false);
  };

  const look = async () => {
    if (looking || adding) return;
    const signal = start();
    setLooking(true);
    setRefused(undefined);
    setProblem(undefined);
    setFound(undefined);
    const kind = step === "computer" ? "computer" : provider;
    try {
      const answer = await coreJson<ModelSourceLook>("/api/models/look", {
        method: "POST",
        signal,
        json:
          kind === "computer"
            ? { kind, address: address.trim() }
            : { kind, key: key.trim() },
      });
      if (signal.aborted) return;
      setModel((selected) =>
        selected &&
        answer.found &&
        answer.models.some((choice) => choice.id === selected)
          ? selected
          : "",
      );
      if (!answer.found) {
        setRefused({
          problem: answer.problem,
          kind,
          address: answer.address ?? address.trim(),
        });
      } else if (answer.models.length === 0) {
        setRefused({ problem: "empty", kind });
      } else {
        setFound({ models: answer.models, address: answer.address });
      }
    } catch (error) {
      if (!signal.aborted)
        setProblem({
          title:
            kind === "computer"
              ? words.couldntCheckAddress
              : words.couldntCheckKey,
          reason: problemReason(language, error),
        });
    } finally {
      if (!signal.aborted) setLooking(false);
    }
  };

  // The dialog stays open on the new source's check, which its id finds in
  // the page's answers.
  const showCheck = (info: AddSourceResponse, before: ReadonlySet<string>) => {
    let id = info.addedSourceId;
    if (id === undefined) {
      const unfamiliar = info.sources.filter(
        (source) => !before.has(source.id),
      );
      if (unfamiliar.length === 1) id = unfamiliar[0]?.id;
    }
    props.onAdded(info);
    setAdding(false);
    if (id) setAdded(id);
    else props.onOpenChange(false);
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!found || !canAdd || adding) return;
    if (step === "computer" && !computer.trim()) return;
    const before = new Set(props.info.sources.map((source) => source.id));
    const signal = start();
    setAdding(true);
    setProblem(undefined);
    try {
      const info = await coreJson<AddSourceResponse>("/api/models/sources", {
        method: "POST",
        signal,
        json:
          step === "computer"
            ? {
                kind: "computer",
                address: found.address ?? address.trim(),
                computer: computer.trim(),
                model,
              }
            : { kind: provider, key: key.trim(), model },
      });
      signal.throwIfAborted();
      showCheck(info, before);
    } catch (error) {
      if (signal.aborted) return;
      setProblem({
        title: words.couldntAdd(
          step === "computer" ? computer.trim() : providerNames[provider],
        ),
        reason: problemReason(language, error),
      });
      setAdding(false);
    }
  };

  // What the check found, under the field it checked: where the eye is
  // after pressing Check.
  const status = found && (
    <p role="status" className="m-0 flex items-start gap-2 text-sm font-medium">
      <CircleCheck
        aria-hidden="true"
        className="mt-px size-4.5 shrink-0 fill-(--leaf-text) text-background"
      />
      {step === "computer"
        ? words.foundOllama(
            found.address ?? address.trim(),
            found.models.length,
          )
        : words.keyWorks(found.models.length)}
    </p>
  );
  const foundEdge = found ? "border-(--leaf-text)/60" : undefined;
  const problemLine = problem && (
    <Problem title={problem.title}>{problem.reason}</Problem>
  );
  const refusedLine = refused && (
    <FieldProblem>
      {refused.problem !== "empty"
        ? problemText(language, refused.problem, refused)
        : refused.kind === "computer"
          ? words.noLocalModels
          : words.noModelsForKey(providerNames[refused.kind])}
    </FieldProblem>
  );
  const models = found && (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={ids.model} className={fieldLabel}>
        {words.model}
      </label>
      <ModelPicker
        id={ids.model}
        aria-describedby={step === "computer" ? `${ids.model}-help` : undefined}
        models={found.models}
        value={model}
        onChange={setModel}
        disabled={adding}
      />
      {/* A provider lists only models that can use the tool, so there is
          nothing to say there; a computer has only what was pulled. */}
      {step === "computer" && (
        <p id={`${ids.model}-help`} className={help}>
          {words.pullAnother}
        </p>
      )}
    </div>
  );
  // What pressing Add and check does, and what it costs, right above it.
  const checkCard = (
    <div className="flex flex-col gap-1 rounded-md bg-card px-4 py-3">
      <span className="text-sm font-medium">{words.runsACheck}</span>
      <p className={cardLine}>{words.asksOneQuestion}</p>
      {step === "provider" && <p className={cardLine}>{words.checkCost}</p>}
      {step === "provider" && provider === "openrouter" && (
        <p className={cardLine}>{words.openRouterPasses}</p>
      )}
      {step === "provider" && provider === "anthropic" && (
        <p className={cardLine}>{words.anthropicKeeps}</p>
      )}
    </div>
  );
  const addedSource = added
    ? props.info.sources.find((source) => source.id === added)
    : undefined;

  const setOpen = (open: boolean) => {
    if (adding) return;
    if (!open) cancel();
    props.onOpenChange(open);
  };

  return (
    <Dialog open={props.open} onOpenChange={setOpen}>
      <DialogContent
        lang={language}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          props.onCloseAutoFocus();
        }}
      >
        {added ? (
          <SourceCheck
            source={addedSource}
            inUse={props.info.sources.find(
              (source) => source.inUse && source.id !== added,
            )}
            done="addedToSources"
            onClose={() => props.onOpenChange(false)}
            onChanged={props.onAdded}
          />
        ) : null}

        {!added && step === "where" && (
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              setStep(where);
            }}
          >
            <DialogHeader>
              <DialogTitle>{words.addSource}</DialogTitle>
              <DialogDescription>{words.chooseWhere}</DialogDescription>
            </DialogHeader>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">{words.whereItRuns}</legend>
              {places.map((place) => (
                <label key={place} className={choice}>
                  <input
                    type="radio"
                    name="where"
                    checked={where === place}
                    onChange={() => setWhere(place)}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                  />
                  <span className="flex flex-col gap-0.5 leading-tight">
                    <span className="text-sm font-medium">
                      {words.places[place]}
                    </span>
                    <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                      {placeDetail(language, place)}
                    </span>
                    <span className="mt-0.5 text-xs leading-4 font-medium text-muted-foreground">
                      <LocalOrCloudLine is={placeLocalOrCloud(place)} />
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                {shell.cancel}
              </Button>
              <Button type="submit">{words.continue}</Button>
            </DialogFooter>
          </form>
        )}

        {!added && step === "sanctum" && (
          <AddSanctum
            apps={props.apps}
            onBack={() => setStep("where")}
            onAdded={(info) =>
              showCheck(
                info,
                new Set(props.info.sources.map((source) => source.id)),
              )
            }
            onAppAdded={(app) => props.onAppAdded?.(app)}
            onClose={() => setOpen(false)}
            onOpenOllama={
              props.onOpenApp &&
              (() => {
                props.onOpenChange(false);
                props.onOpenApp?.(ollamaAppId);
              })
            }
            busy={adding}
            onBusy={setAdding}
          />
        )}

        {!added && step === "computer" && (
          <form className="flex flex-col gap-5" onSubmit={add}>
            <DialogHeader>
              <DialogTitle>{words.addComputer}</DialogTitle>
              <DialogDescription>{words.installOllama}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.address} className={fieldLabel}>
                {words.address}
              </label>
              <div className="flex gap-2">
                <Input
                  id={ids.address}
                  value={address}
                  inputMode="url"
                  autoComplete="off"
                  maxLength={260}
                  disabled={adding}
                  autoFocus
                  aria-describedby={`${ids.address}-help`}
                  aria-invalid={!!refused}
                  className={foundEdge}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    forget();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !found) {
                      event.preventDefault();
                      if (address.trim() && !looking) void look();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!address.trim() || looking || adding}
                  onClick={() => void look()}
                >
                  {(refused || problem) && !found
                    ? words.checkAgain
                    : words.check}
                </Button>
              </div>
              {status}
              {refusedLine}
              <p id={`${ids.address}-help`} className={help}>
                {words.addressHelp}
              </p>
            </div>
            {found && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={ids.computer} className={fieldLabel}>
                  {words.computer}
                </label>
                <Input
                  id={ids.computer}
                  value={computer}
                  placeholder={words.computerExample}
                  maxLength={64}
                  disabled={adding}
                  onChange={(event) => setComputer(event.target.value)}
                  required
                />
              </div>
            )}
            {models}
            {checkCard}
            {problemLine}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={adding}
                onClick={() => {
                  forget();
                  setStep("where");
                }}
              >
                {shell.back}
              </Button>
              <Button
                type="submit"
                disabled={!canAdd || !computer.trim() || adding}
              >
                {words.addAndCheck}
              </Button>
            </DialogFooter>
          </form>
        )}

        {!added && step === "provider" && (
          <form className="flex flex-col gap-5" onSubmit={add}>
            <DialogHeader>
              <DialogTitle>{words.addProvider}</DialogTitle>
              <DialogDescription>{words.atProvider}</DialogDescription>
            </DialogHeader>
            <SegmentedControl
              label={words.provider}
              options={providerOptions}
              value={provider}
              onValueChange={(each) => {
                if (each === provider) return;
                setProvider(each);
                setKey("");
                forget();
              }}
              disabled={adding}
              phoneMenu
              className="self-start"
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.key} className={fieldLabel}>
                {words.apiKey}
              </label>
              <div className="flex gap-2">
                <Input
                  id={ids.key}
                  type="password"
                  value={key}
                  autoComplete="off"
                  maxLength={512}
                  disabled={adding}
                  autoFocus
                  aria-describedby={`${ids.key}-help`}
                  aria-invalid={!!refused}
                  className={foundEdge}
                  onChange={(event) => {
                    setKey(event.target.value);
                    forget();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !found) {
                      event.preventDefault();
                      if (key.trim().length >= 8 && !looking) void look();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={key.trim().length < 8 || looking || adding}
                  onClick={() => void look()}
                >
                  {words.checkKey}
                </Button>
              </div>
              {status}
              {refusedLine}
              <p id={`${ids.key}-help`} className={help}>
                {words.keyHelp(providerNames[provider])}
              </p>
            </div>
            {models}
            {checkCard}
            {problemLine}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={adding}
                onClick={() => {
                  forget();
                  setStep("where");
                }}
              >
                {shell.back}
              </Button>
              <Button type="submit" disabled={!canAdd || adding}>
                {words.addAndCheck}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
