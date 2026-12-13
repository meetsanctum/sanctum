import type {
  AppInfo,
  PieceInfo,
  PieceKind,
  RunMode,
  WorkflowInfo,
  WorkflowNode,
  WorkflowProblem,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Card,
  Input,
  PageBar,
  PageSection,
  Problem,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@meetsanctum/ui-sdk/pickers";
import { cn } from "cn";
import {
  ChevronDown,
  CircleAlert,
  EllipsisVertical,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";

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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { CoreError } from "../core-fetch";
import { shellWords } from "../shell-words";
import {
  Chooser,
  deviceCommandFor,
  deviceKindsFor,
  withDevice,
  type NewNode,
} from "./chooser";
import { pieceOf, problemOf, type Automations } from "./data";
import { FieldControl, type Home } from "./fields";
import { withRangeKept } from "./number-fields";
import { autoName, graphOf, isSimple, needsValue } from "./graph";
import { PieceIcon, Sentence } from "./parts";
import { problemText } from "./problems";
import {
  fieldKind,
  fieldsOf,
  nodeParts,
  sentenceStart,
  type Names,
  type Part,
} from "./sentences";
import { automationsWords } from "./words";

// The editor: cards that read as sentences under When, And and Then, each
// value a token pressed to change it in place, and one primary button that
// moves along as it is built: Add a trigger, then Add a step, then Save in
// the top bar, which says what it waits for. A new automation is named after
// what starts it until someone names it.

type Draft = {
  name: string;
  enabled: boolean;
  runMode: RunMode;
  nodes: WorkflowNode[];
};

const kinds = ["trigger", "condition", "step"] as const;
const runModes: readonly RunMode[] = [
  "single",
  "restart",
  "queued",
  "parallel",
];

function draftOf(workflow: WorkflowInfo | undefined): Draft {
  return workflow
    ? {
        name: workflow.name,
        enabled: workflow.enabled,
        runMode: workflow.runMode,
        nodes: graphOf(workflow.graph.nodes).nodes,
      }
    : { name: "", enabled: true, runMode: "single", nodes: [] };
}

function newId(kind: PieceKind) {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${kind}-${hex.join("")}`;
}

function changeField(
  piece: PieceInfo,
  node: WorkflowNode,
  home: Home,
  name: string,
  value: unknown,
) {
  const field = fieldsOf(piece.config)[name] ?? {};
  const config = withRangeKept(home, { ...node.config, [name]: value }, name);
  const device =
    field.names === "device"
      ? home.devices.find((each) => each.id === value)
      : undefined;
  return device ? withDevice(piece, config, device) : config;
}

export function EditorPage(props: {
  id: string | undefined;
  automations: Automations;
  apps: readonly AppInfo[];
  home: Home;
  names: Names;
  back(): void;
  /** Asks for some of an app's optional permissions, for a piece that needs them. */
  ask(app: string, permissions: readonly string[]): Promise<boolean>;
}) {
  const { workflows, pieces } = props.automations;
  const workflow = props.id
    ? workflows?.find((each) => each.id === props.id)
    : undefined;
  const loading = props.id !== undefined && workflows === undefined;
  const initial = useMemo(() => draftOf(workflow), [workflow]);
  const [edited, setEdited] = useState<Draft>();
  const draft = edited ?? initial;
  const [adding, setAdding] = useState<PieceKind | null>(null);
  const [saving, setSaving] = useState(false);
  // What didn't happen, and why.
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  // The core's problems, as saved or as a failed save answered.
  const [answered, setProblems] = useState<WorkflowProblem[]>();
  const problems = answered ?? workflow?.problems ?? [];
  const [deleting, setDeleting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [allOptions, setAllOptions] = useState<string>();
  const { language, words } = useWords(automationsWords);
  const shell = useWords(shellWords).words;

  if (loading || !pieces) {
    return <PageBar title={words.editAutomation} titleLang={language} />;
  }
  if (props.id && !workflow) {
    return (
      <div lang={language} className="contents">
        <PageBar title={words.editAutomation} titleLang={language}>
          <Button variant="outline" lang={language} onClick={props.back}>
            {shell.done}
          </Button>
        </PageBar>
        <p className="m-0 text-[15px]">{words.gone}</p>
      </div>
    );
  }
  // One an app keeps, or of a shape this editor doesn't save, reads only.
  const readOnly = workflow
    ? workflow.app !== null || !isSimple(workflow.graph)
    : false;

  const change = (next: Partial<Draft>) => setEdited({ ...draft, ...next });
  const setNodes = (nodes: WorkflowNode[]) => change({ nodes });
  const nodesOf = (kind: PieceKind) =>
    draft.nodes.filter((node) => node.kind === kind);
  const nodeProblems = (node: WorkflowNode) =>
    problems.filter((each) => each.node === node.id);
  const missing = draft.nodes.filter((node) =>
    needsValue(
      language,
      pieceOf(pieces, node),
      node,
      props.names,
      nodeProblems(node),
    ),
  ).length;
  const hasTrigger = nodesOf("trigger").length > 0;
  const hasStep = nodesOf("step").length > 0;
  const waitsFor =
    !hasTrigger && !hasStep
      ? words.addTriggerAndStep
      : !hasTrigger
        ? words.addTrigger
        : !hasStep
          ? words.addStep
          : missing > 0
            ? words.fillIn(missing)
            : undefined;
  const automatic = autoName(language, draft.nodes, pieces, props.names);
  const dirty =
    edited !== undefined && JSON.stringify(edited) !== JSON.stringify(initial);

  const save = async () => {
    setSaving(true);
    setProblem(undefined);
    const name = draft.name.trim() || automatic || words.newAutomation;
    const graph = graphOf(draft.nodes);
    try {
      if (workflow) {
        await props.automations.update({
          id: workflow.id,
          name,
          runMode: draft.runMode,
          graph,
        });
      } else {
        await props.automations.add({
          name,
          enabled: draft.enabled,
          runMode: draft.runMode,
          graph,
        });
      }
      props.back();
    } catch (error) {
      setProblem({
        title: workflow ? words.notSaved(workflow.name) : words.notAdded(name),
        reason: problemOf(language, error),
      });
      // The core's problems mark the cards they are about.
      if (error instanceof CoreError && error.code === "invalid_workflow") {
        const body = error.body as { problems?: WorkflowProblem[] } | null;
        setProblems(Array.isArray(body?.problems) ? body.problems : []);
      }
    } finally {
      setSaving(false);
    }
  };

  const updateNode = (node: WorkflowNode, config: Record<string, unknown>) => {
    setNodes(
      draft.nodes.map((each) =>
        each.id === node.id ? { ...each, config } : each,
      ),
    );
    // A changed value answers the problem it had.
    setProblems(problems.filter((each) => each.node !== node.id));
  };
  const move = (node: WorkflowNode, by: -1 | 1) => {
    const same = nodesOf(node.kind);
    const at = same.findIndex((each) => each.id === node.id);
    const other = same[at + by];
    if (!other) return;
    setNodes(
      draft.nodes.map((each) =>
        each.id === node.id ? other : each.id === other.id ? node : each,
      ),
    );
  };
  // A piece that needs one of its app's optional permissions that is off
  // asks for it first, once Add has closed, and goes in only once allowed.
  const add = async (picked: NewNode) => {
    const piece = pieceOf(pieces, picked);
    const app = props.apps.find((each) => each.id === piece?.app);
    const off = (app ? (piece?.needs ?? []) : []).filter(
      (id) => !app!.permissions.includes(id),
    );
    setAdding(null);
    if (app && off.length > 0 && !(await props.ask(app.id, off))) return;
    const node = { ...picked, id: newId(picked.kind) } as WorkflowNode;
    setNodes([...draft.nodes, node]);
  };

  const title = workflow ? words.editAutomation : words.newAutomation;
  const option = draft.nodes.find((node) => node.id === allOptions);
  const optionPiece = option && pieceOf(pieces, option);

  return (
    <div lang={language} className="contents">
      <PageBar title={title} titleLang={language}>
        {waitsFor && !readOnly && (
          <span
            lang={language}
            className="flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-muted-foreground max-sm:hidden"
          >
            {missing > 0 && hasTrigger && hasStep && (
              <CircleAlert aria-hidden="true" className="size-3.5" />
            )}
            {waitsFor}
          </span>
        )}
        <Button
          variant="outline"
          lang={language}
          onClick={() => (dirty ? setDiscarding(true) : props.back())}
        >
          {shell.cancel}
        </Button>
        <Button
          lang={language}
          disabled={saving || readOnly || waitsFor !== undefined}
          onClick={() => void save()}
          aria-describedby={waitsFor ? "save-waits" : undefined}
        >
          {saving ? words.saving : shell.save}
        </Button>
      </PageBar>
      <div className="flex max-w-160 flex-col gap-6">
        {waitsFor && !readOnly && (
          <p
            id="save-waits"
            className={cn(
              "m-0 flex items-center gap-1.5 text-[13px] leading-[18px] font-medium sm:sr-only",
              missing > 0 ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {waitsFor}
          </p>
        )}
        {readOnly && (
          <Card className="flex-row items-center gap-3 px-4 py-3.5">
            <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
            <span className="text-[15px] leading-5">
              {workflow?.app
                ? words.keptThere(props.names.app(workflow.app) ?? workflow.app)
                : words.madeAnotherWay}
            </span>
          </Card>
        )}
        {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
        <PageSection id="editor-name" title={shell.name}>
          <Input
            aria-label={shell.name}
            value={draft.name}
            disabled={readOnly}
            placeholder={automatic ?? words.namedAfter}
            maxLength={120}
            onChange={(event) => change({ name: event.target.value })}
            className="m-1 w-auto bg-background"
          />
        </PageSection>
        {kinds.map((kind) => {
          const list = nodesOf(kind);
          const primary =
            !readOnly &&
            ((kind === "trigger" && !hasTrigger) ||
              (kind === "step" && hasTrigger && !hasStep));
          return (
            <PageSection
              key={kind}
              id={`editor-${kind}`}
              title={words.sections[kind]}
              hint={list.length === 0 ? words.hints[kind] : undefined}
            >
              {list.map((node, index) => {
                const piece = pieceOf(pieces, node);
                return (
                  <div key={node.id} className="flex flex-col">
                    {kind === "step" && index > 0 && (
                      <span className="ps-12.5 text-[13px] leading-4 font-medium text-muted-foreground">
                        {words.then}
                      </span>
                    )}
                    <NodeCard
                      node={node}
                      piece={piece}
                      apps={props.apps}
                      home={props.home}
                      names={props.names}
                      problems={nodeProblems(node)}
                      readOnly={readOnly}
                      first={index === 0}
                      last={index === list.length - 1}
                      onChange={(config) => updateNode(node, config)}
                      onMove={(by) => move(node, by)}
                      onRemove={() =>
                        setNodes(
                          draft.nodes.filter((each) => each.id !== node.id),
                        )
                      }
                      onAllOptions={() => setAllOptions(node.id)}
                    />
                  </div>
                );
              })}
              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                  <Button
                    size="sm"
                    variant={primary ? "default" : "outline"}
                    onClick={() => setAdding(kind)}
                  >
                    <Plus aria-hidden="true" />
                    {words.add[kind]}
                  </Button>
                  {kind === "step" && (
                    // Try would run the draft's steps once without saving;
                    // it is disabled.
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled
                        aria-describedby="try-later"
                      >
                        <Play aria-hidden="true" />
                        {words.trySteps}
                      </Button>
                      <span
                        id="try-later"
                        className="text-[13px] leading-[18px] font-medium text-muted-foreground"
                      >
                        {words.notInThisVersion}
                      </span>
                    </>
                  )}
                </div>
              )}
            </PageSection>
          );
        })}
        <PageSection id="editor-run-mode" title={words.ifStartsAgain}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild disabled={readOnly}>
              <Button
                variant="outline"
                type="button"
                className="m-1 justify-between"
              >
                {words.runModes[draft.runMode]}
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent lang={language} align="start">
              <DropdownMenuRadioGroup
                value={draft.runMode}
                onValueChange={(mode) => change({ runMode: mode as RunMode })}
              >
                {runModes.map((mode) => (
                  <DropdownMenuRadioItem key={mode} value={mode}>
                    {words.runModes[mode]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </PageSection>
        {workflow && workflow.app === null && (
          <div>
            <Button
              variant="ghost"
              className="-ms-2.5"
              onClick={() => setDeleting(true)}
            >
              <Trash2 aria-hidden="true" />
              {words.deleteAutomation}
            </Button>
          </div>
        )}
      </div>
      <Chooser
        kind={adding}
        pieces={pieces}
        home={props.home}
        apps={props.apps}
        names={props.names}
        onPick={(picked) => void add(picked)}
        onClose={() => setAdding(null)}
      />
      <Dialog
        open={option !== undefined}
        onOpenChange={(open) => !open && setAllOptions(undefined)}
      >
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{optionPiece?.title ?? words.allOptions}</DialogTitle>
            <DialogDescription>{words.allOptionsDetail}</DialogDescription>
          </DialogHeader>
          {option && optionPiece && (
            <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto">
              {Object.entries(fieldsOf(optionPiece.config))
                .filter(([, field]) => field.hidden !== true)
                .map(([name, field]) => (
                  <div key={name} className="flex flex-col gap-1.5">
                    <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                      {String(field.title ?? sentenceStart(name))}
                    </span>
                    <FieldControl
                      name={name}
                      field={field}
                      value={option.config[name]}
                      context={{
                        home: props.home,
                        config: option.config,
                        deviceKinds: deviceKindsFor(optionPiece, option.config),
                        deviceCommand: deviceCommandFor(
                          optionPiece,
                          option.config,
                        ),
                      }}
                      onChange={(value) =>
                        updateNode(
                          option,
                          changeField(
                            optionPiece,
                            option,
                            props.home,
                            name,
                            value,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setAllOptions(undefined)}>
              {shell.done}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.deleteNamed(workflow?.name ?? "")}</DialogTitle>
            <DialogDescription>{words.deleteDetail}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              {shell.cancel}
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                try {
                  await props.automations.remove(workflow!.id);
                  setDeleting(false);
                  props.back();
                } catch (error) {
                  setDeleting(false);
                  setProblem({
                    title: words.notDeleted(workflow!.name),
                    reason: problemOf(language, error),
                  });
                }
              }}
            >
              {words.deleteAutomation}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={discarding} onOpenChange={setDiscarding}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.discard}</DialogTitle>
            <DialogDescription>{words.discardDetail}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDiscarding(false)}>
              {words.keepEditing}
            </Button>
            <Button variant="destructive" onClick={props.back}>
              {words.discardChanges}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NodeCard(props: {
  node: WorkflowNode;
  piece: PieceInfo | undefined;
  apps: readonly AppInfo[];
  home: Home;
  names: Names;
  problems: WorkflowProblem[];
  readOnly: boolean;
  first: boolean;
  last: boolean;
  onChange(config: Record<string, unknown>): void;
  onMove(by: -1 | 1): void;
  onRemove(): void;
  onAllOptions(): void;
}) {
  const { language, words } = useWords(automationsWords);
  const shell = useWords(shellWords).words;
  const { node, piece } = props;
  const marked = new Set(
    props.problems.flatMap((each) =>
      each.field ? [each.field.split(".")[0]] : [],
    ),
  );
  const parts: Part[] = piece
    ? nodeParts(language, piece, node, props.names).map((part) =>
        typeof part !== "string" && marked.has(part.field)
          ? { ...part, missing: true }
          : part,
      )
    : [words.pieceGone(node.piece)];
  const label = parts
    .map((part) => (typeof part === "string" ? part : part.text))
    .join("");
  return (
    <div className="flex items-start gap-3 rounded-sm py-1.5 ps-2.5 pe-1">
      <span className="mt-0.5">
        <PieceIcon
          piece={piece}
          node={node}
          apps={props.apps}
          names={props.names}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Sentence
          parts={parts}
          token={
            piece && !props.readOnly
              ? (part) => (
                  <Token
                    part={part}
                    piece={piece}
                    node={node}
                    home={props.home}
                    onChange={props.onChange}
                  />
                )
              : undefined
          }
        />
        {props.problems.map((problem, index) => (
          <span
            key={index}
            className="flex items-center gap-1.5 text-[13px] leading-[18px] font-medium"
          >
            <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            {problemText(language, problem, props.names)}
          </span>
        ))}
      </span>
      {!props.readOnly && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={shell.more(label)}
            >
              <EllipsisVertical aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent lang={language} align="end">
            {piece && (
              <DropdownMenuItem onSelect={props.onAllOptions}>
                {words.allOptions}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={props.first}
              onSelect={() => props.onMove(-1)}
            >
              {words.moveUp}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={props.last}
              onSelect={() => props.onMove(1)}
            >
              {words.moveDown}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={props.onRemove}>
              {words.remove}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// A value in a sentence, pressed to change it in a popover beside it.
function Token(props: {
  part: Exclude<Part, string>;
  piece: PieceInfo;
  node: WorkflowNode;
  home: Home;
  onChange(config: Record<string, unknown>): void;
}) {
  const [open, setOpen] = useState(false);
  const { language } = useWords(automationsWords);
  const shell = useWords(shellWords).words;
  const { part, piece, node } = props;
  const field = fieldsOf(piece.config)[part.field] ?? {};
  const set = (value: unknown) => {
    const kind = fieldKind(language, field);
    props.onChange(changeField(piece, node, props.home, part.field, value));
    // A pick from a list is the answer; the rest stay open to adjust.
    if (
      ["names", "place", "choice", "entityOf", "options", "boolean"].includes(
        kind.kind,
      )
    ) {
      setOpen(false);
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "mx-px inline-flex h-7 items-center rounded-sm border border-transparent px-2 align-baseline text-[15px] leading-[22px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            part.missing && !open
              ? "border-dashed border-muted-foreground"
              : "bg-foreground/12",
            open && "bg-foreground text-background",
          )}
        >
          {part.text}
        </button>
      </PopoverTrigger>
      <PopoverContent
        lang={language}
        align="start"
        className="w-90 max-w-[calc(100vw-2rem)] gap-3 p-3.5"
      >
        <FieldControl
          name={part.field}
          field={field}
          value={node.config[part.field]}
          context={{
            home: props.home,
            config: node.config,
            deviceKinds: deviceKindsFor(piece, node.config),
            deviceCommand: deviceCommandFor(piece, node.config),
          }}
          onChange={set}
        />
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
            {shell.done}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
