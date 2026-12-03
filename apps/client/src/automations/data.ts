import type {
  AppInfo,
  DeviceInfo,
  EntityInfo,
  Language,
  PieceInfo,
  Places,
  WorkflowGraph,
  WorkflowInfo,
  WorkflowRunInfo,
} from "@meetsanctum/app-sdk";
import type { PersonInfo } from "@meetsanctum/auth-protocol";
import { useLanguage, type LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CoreError, coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import type { Names } from "./sentences";
import { automationsWords } from "./words";

// What Automations reads from the core: the household's workflows and the
// pieces they are built from, which every person and shared device may read
// and change, and the entities their configs name. Workflows have no live
// messages, so the list reloads whenever the live feed refreshes and after
// each change made here.

export type NewWorkflow = {
  name: string;
  enabled?: boolean;
  runMode?: WorkflowInfo["runMode"];
  graph: WorkflowGraph;
};

/** A problem the core reports for a request, in words for the page. */
export function problemOf(language: Language, error: unknown) {
  if (error instanceof CoreError) {
    if (error.code === "invalid_workflow") {
      return automationsWords[language].invalidWorkflow;
    }
    if (error.code === "not_found") return automationsWords[language].gone;
  }
  return problemReason(language, error);
}

export function runProblemOf(language: Language, name: string, error: unknown) {
  const words = automationsWords[language];
  if (
    error instanceof CoreError &&
    ((error.status < 500 && error.status !== 408) ||
      error.code === "stopping" ||
      error.code === "update_pending")
  ) {
    return { title: words.didntRun(name), reason: problemOf(language, error) };
  }
  return { title: words.notConfirmed(name), reason: words.checkHistory };
}

/** Pieces with their titles, sentences and fields in one language. */
export function piecesIn(language: Language) {
  return coreJson<PieceInfo[]>(`/api/workflows/pieces?language=${language}`);
}

function runs(id: string) {
  return coreJson<WorkflowRunInfo[]>(
    `/api/workflows/runs?workflow=${encodeURIComponent(id)}`,
  );
}

export function useAutomations(live: LiveFeed) {
  const language = useLanguage();
  const [workflows, setWorkflows] = useState<WorkflowInfo[]>();
  const [pieces, setPieces] = useState<PieceInfo[]>();
  const [entities, setEntities] = useState<EntityInfo[]>([]);
  // Who ran a workflow by hand, for its history.
  const [people, setPeople] = useState<PersonInfo[]>([]);
  // Why the list didn't load, worded as it shows.
  const [failure, setFailure] = useState<{ error: unknown }>();
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    try {
      const [nextWorkflows, nextPieces, nextEntities, nextPeople] =
        await Promise.all([
          coreJson<WorkflowInfo[]>("/api/workflows"),
          piecesIn(language),
          // Names for what configs and runs name; the list works without.
          coreJson<EntityInfo[]>("/api/entities").catch(() => []),
          coreJson<PersonInfo[]>("/api/people").catch(() => []),
        ]);
      if (id !== loadId.current) return;
      setWorkflows(nextWorkflows);
      setPieces(nextPieces);
      setEntities(nextEntities);
      setPeople(nextPeople);
      setFailure(undefined);
    } catch (error) {
      if (id === loadId.current) setFailure({ error });
    }
  }, [language]);

  useEffect(() => {
    void load();
    return live.subscribe({
      message() {},
      refresh: () => void load(),
    });
  }, [live, load]);

  // Each change answers with the workflow as it now is.
  const replace = useCallback((workflow: WorkflowInfo) => {
    setWorkflows((current) =>
      current?.some((each) => each.id === workflow.id)
        ? current.map((each) => (each.id === workflow.id ? workflow : each))
        : [...(current ?? []), workflow],
    );
    return workflow;
  }, []);

  const actions = useMemo(
    () => ({
      add: (workflow: NewWorkflow) =>
        coreJson<WorkflowInfo>("/api/workflows/add", {
          method: "POST",
          json: workflow,
        }).then(replace),
      update: (changes: Partial<NewWorkflow> & { id: string }) =>
        coreJson<WorkflowInfo>("/api/workflows/update", {
          method: "POST",
          json: changes,
        }).then(replace),
      remove: async (id: string) => {
        await coreJson("/api/workflows/remove", {
          method: "POST",
          json: { id },
        });
        setWorkflows((current) => current?.filter((each) => each.id !== id));
      },
      run: async (id: string) => {
        const run = await coreJson<WorkflowRunInfo>("/api/workflows/run", {
          method: "POST",
          json: { id },
        });
        // Its last run and status come with the list.
        void load();
        return run;
      },
    }),
    [load, replace],
  );

  const problem = failure && problemOf(language, failure.error);
  return {
    workflows,
    pieces,
    entities,
    people,
    problem,
    load,
    runs,
    ...actions,
  };
}

export type Automations = ReturnType<typeof useAutomations>;

/** What a config's ids are called in this home. */
export function namesOf(
  places: Places | undefined,
  devices: readonly DeviceInfo[],
  apps: readonly AppInfo[],
  entities: readonly EntityInfo[],
  time: Names["time"],
): Names {
  return {
    room: (id) => places?.rooms.find((room) => room.id === id)?.name,
    floor: (id) => places?.floors.find((floor) => floor.id === id)?.name,
    zone: (id) => places?.zones.find((zone) => zone.id === id)?.name,
    device: (id) => {
      const device = devices.find((each) => each.id === id);
      return (
        device && {
          name: device.name,
          kinds: device.capabilities.map((capability) => capability.kind),
        }
      );
    },
    entity: (type, key) =>
      entities.find((each) => each.type === type && each.key === key)?.name,
    app: (id) => apps.find((app) => app.id === id)?.name,
    time,
  };
}

/** A piece by the node that uses it. */
export function pieceOf(
  pieces: readonly PieceInfo[] | undefined,
  node: { kind: string; app?: string; piece: string },
) {
  return pieces?.find(
    (piece) =>
      piece.kind === node.kind &&
      piece.id === node.piece &&
      piece.app === (node.app ?? null),
  );
}
