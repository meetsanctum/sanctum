import type {
  AppInfo,
  Language,
  PieceInfo,
  WorkflowInfo,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Card,
  PageBar,
  PageBarButton,
  PageSection,
  Problem,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { ChevronRight, CircleAlert, Play, Plus } from "lucide-react";
import { Fragment, useState } from "react";

import { shellWords } from "../shell-words";
import { blockedBy, blockedLine } from "./blocked";
import { pieceOf, runProblemOf, type Automations } from "./data";
import { PieceIcon, Status, TriggerCard } from "./parts";
import {
  cardOf,
  compareGroups,
  coreGroup,
  groupOf,
  isByHand,
  nodeParts,
  plain,
  type Group,
  type Names,
} from "./sentences";
import { listStatus, nextOf } from "./when";
import { automationsWords } from "./words";

// Automations' list: each workflow once, grouped by the type of what starts
// it, in one column across the page. A row leads with its trigger's card,
// then its name and what it does, and its status on the right; a row that
// runs by hand has Run before its chevron. One that can't run says why in
// place of what it does, whether it needs changing or an app keeps it from
// running (blocked.ts). A row's name and line stay on one line each.

type Row = {
  workflow: WorkflowInfo;
  // Where it sorts within its group: a time of day, else its name.
  order: string;
};

function triggersOf(workflow: WorkflowInfo) {
  return workflow.graph.nodes.filter((node) => node.kind === "trigger");
}

/** Whether every trigger is Run by hand, so Run is what starts it. */
export function byHand(workflow: WorkflowInfo, pieces: readonly PieceInfo[]) {
  const triggers = triggersOf(workflow);
  return (
    triggers.length > 0 &&
    triggers.every((node) => isByHand(pieceOf(pieces, node)))
  );
}

/** What it does, in one line: its steps' sentences joined. */
export function stepsLine(
  language: Language,
  workflow: WorkflowInfo,
  pieces: readonly PieceInfo[],
  names: Names,
) {
  return (
    workflow.graph.nodes
      .filter((node) => node.kind === "step")
      .map((node) => {
        const piece = pieceOf(pieces, node);
        return piece ? nodeParts(language, piece, node, names) : [node.piece];
      })
      .reduce<string | undefined>((line, step) => {
        if (line === undefined) return plain(step);
        const [first, ...rest] = step;
        const { andThen } = automationsWords[language];
        return typeof first === "string"
          ? andThen(line, first, plain(rest))
          : andThen(line, "", plain(step));
      }, undefined) ?? ""
  );
}

function rowsOf(
  language: Language,
  workflows: readonly WorkflowInfo[],
  pieces: readonly PieceInfo[],
  names: Names,
) {
  const groups = new Map<string, Group & { rows: Row[] }>();
  for (const workflow of workflows) {
    const first = triggersOf(workflow)[0];
    const piece = first && pieceOf(pieces, first);
    const group =
      piece && first
        ? groupOf(language, piece, first, names)
        : coreGroup(language, automationsWords.en.groups.other);
    const config = first?.config ?? {};
    const order =
      typeof config.time === "string"
        ? config.time
        : typeof config.event === "string"
          ? `${config.event === "sunrise" ? 0 : 1}${String(
              Number(config.offsetMinutes ?? 0) + 1000,
            ).padStart(5, "0")}`
          : workflow.name.toLocaleLowerCase();
    const existing = groups.get(group.id);
    if (existing) {
      existing.rows.push({ workflow, order });
    } else {
      groups.set(group.id, { ...group, rows: [{ workflow, order }] });
    }
  }
  for (const { rows } of groups.values()) {
    rows.sort((a, b) => a.order.localeCompare(b.order));
  }
  return [...groups.values()].sort(compareGroups(language));
}

export function AutomationsList(props: {
  automations: Automations;
  apps: readonly AppInfo[];
  names: Names;
  open(page: string, params?: Record<string, string>): void;
  now?: Date;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(automationsWords);
  const shell = useWords(shellWords).words;
  const { workflows, pieces, problem, load } = props.automations;
  const [running, setRunning] = useState<string>();
  // The automation whose run couldn't be started or confirmed.
  const [runProblem, setRunProblem] = useState<{
    id: string;
    title: string;
    reason: string;
  }>();
  const now = props.now ?? new Date();

  const run = async (workflow: WorkflowInfo) => {
    setRunning(workflow.id);
    setRunProblem(undefined);
    try {
      await props.automations.run(workflow.id);
    } catch (error) {
      setRunProblem({
        id: workflow.id,
        ...runProblemOf(language, workflow.name, error),
      });
    } finally {
      setRunning(undefined);
    }
  };

  const bar = (
    <PageBar title={words.automations} titleLang={language}>
      <PageBarButton
        lang={language}
        primary
        icon={Plus}
        label={words.newAutomation}
        onClick={() => props.open("edit")}
      />
    </PageBar>
  );

  if (!workflows || !pieces) {
    return (
      <div lang={language} className="contents">
        {bar}
        {problem ? (
          <Card className="max-w-160 gap-3 px-5 py-4">
            <Problem title={words.notLoaded}>{problem}</Problem>
            <Button
              variant="outline"
              className="self-start"
              onClick={() => void load()}
            >
              {shell.tryAgain}
            </Button>
          </Card>
        ) : (
          // Something at once while it loads: the shape of a list.
          <Card className="gap-1">
            {[0, 1, 2].map((each) => (
              <span
                key={each}
                aria-hidden="true"
                className="h-14 rounded-sm bg-foreground/4"
              />
            ))}
            <span className="sr-only">{words.loading}</span>
          </Card>
        )}
      </div>
    );
  }

  const detachedRunProblem = runProblem &&
    !workflows.some((workflow) => workflow.id === runProblem.id) && (
      <Problem title={runProblem.title}>{runProblem.reason}</Problem>
    );

  if (workflows.length === 0) {
    return (
      <div lang={language} className="contents">
        {bar}
        {detachedRunProblem}
        <Card className="max-w-160 gap-2.5 px-5.5 pt-5 pb-5.5">
          <p className="m-0 text-[15px] leading-[22px] font-medium">
            {words.noneYet}
          </p>
          <p className="m-0 text-[15px] leading-[22px] text-muted-foreground">
            {words.intro}
          </p>
          <ul className="m-0 mt-1 flex list-none flex-col gap-2 p-0 text-[15px] leading-[22px]">
            {words.examples.map((example) => (
              <li key={example}>{example}</li>
            ))}
          </ul>
        </Card>
      </div>
    );
  }

  // An app that isn't running keeps its automations from being next.
  const next = nextOf(
    workflows.filter((each) => !blockedBy(language, each, props.apps, pieces)),
  );
  const groups = rowsOf(language, workflows, pieces, props.names);
  return (
    <div lang={language} className="contents">
      {bar}
      {detachedRunProblem}
      <div className="flex flex-col gap-6">
        {groups.map(({ id, title, rows }, index) => (
          <PageSection key={id} id={`automations-${index}`} title={title}>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {rows.map(({ workflow }) => (
                <Fragment key={workflow.id}>
                  <AutomationRow
                    workflow={workflow}
                    pieces={pieces}
                    apps={props.apps}
                    names={props.names}
                    now={now}
                    nextId={next?.id}
                    running={running === workflow.id}
                    onOpen={() => props.open("automation", { id: workflow.id })}
                    onRun={() => void run(workflow)}
                  />
                  {runProblem?.id === workflow.id && (
                    <li className="pb-1.5">
                      <Problem title={runProblem.title}>
                        {runProblem.reason}
                      </Problem>
                    </li>
                  )}
                </Fragment>
              ))}
            </ul>
          </PageSection>
        ))}
      </div>
      {next?.nextRun && (
        <p className="sr-only">
          {words.nextAt(next.name, clock.timeText(new Date(next.nextRun)))}
        </p>
      )}
    </div>
  );
}

function AutomationRow(props: {
  workflow: WorkflowInfo;
  pieces: readonly PieceInfo[];
  apps: readonly AppInfo[];
  names: Names;
  now: Date;
  nextId: string | undefined;
  running: boolean;
  onOpen(): void;
  onRun(): void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(automationsWords);
  const { workflow, pieces, names } = props;
  const { name } = workflow;
  const triggers = triggersOf(workflow);
  const first = triggers[0];
  const piece = first && pieceOf(pieces, first);
  const card =
    piece && first ? cardOf(language, piece, first, names) : undefined;
  const problem = workflow.problems[0];
  // What needs changing leads; then an app that keeps it from running.
  const blocked = problem
    ? null
    : blockedBy(language, workflow, props.apps, pieces);
  const status = blocked
    ? null
    : listStatus(clock, workflow, { now: props.now, nextId: props.nextId });
  const runs = byHand(workflow, pieces);
  const stepIcons = workflow.graph.nodes
    .filter((node) => node.kind === "step")
    .slice(0, 3);
  return (
    <li className="flex min-w-0 items-center gap-1 rounded-sm hover:bg-foreground/5">
      <button
        type="button"
        onClick={props.onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-sm p-1.5 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:flex-col max-sm:items-start max-sm:gap-1.5 max-sm:p-2"
      >
        <TriggerCard
          icon={
            <PieceIcon
              piece={piece}
              node={first}
              apps={props.apps}
              names={names}
            />
          }
          name={card?.name ?? words.noTrigger}
          specifics={card?.specifics ?? null}
          more={triggers.length - 1}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 max-sm:w-full">
          <span
            className={`truncate text-[15px] leading-5 font-medium${
              workflow.enabled ? "" : " text-muted-foreground"
            }`}
          >
            {name}
          </span>
          {problem || blocked ? (
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] font-medium">
              <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">
                {problem
                  ? words.cantRunUntilChanged
                  : blockedLine(language, blocked!)}
              </span>
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
              {stepIcons.map((node) => (
                <PieceIcon
                  key={node.id}
                  piece={pieceOf(pieces, node)}
                  node={node}
                  apps={props.apps}
                  names={names}
                  size="small"
                />
              ))}
              <span className="truncate">
                {stepsLine(language, workflow, pieces, names)}
              </span>
            </span>
          )}
        </span>
        {status && !runs && (
          // A phone leaves the status out; the automation's page has it.
          <Status kind={status.kind} ink={status.ink} className="max-sm:hidden">
            {status.text}
          </Status>
        )}
      </button>
      {runs && (
        <Button
          variant="outline"
          size="sm"
          disabled={props.running || workflow.problems.length > 0 || !!blocked}
          onClick={props.onRun}
          aria-label={words.runNamed(name)}
        >
          <Play aria-hidden="true" />
          {props.running ? words.runningNow : words.run}
        </Button>
      )}
      <ChevronRight
        aria-hidden="true"
        className="me-2.5 size-4 shrink-0 text-muted-foreground"
      />
    </li>
  );
}
