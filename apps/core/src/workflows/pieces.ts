import {
  capabilityOf,
  householdTiers,
  picked,
  pickPieceWords,
  pickSchemaWords,
  standardEntityTypes,
  workflowRefinementCodes,
  type WorkflowRefinementCode,
  type Language,
  type Localized,
  type PieceInfo,
  type PieceKind,
  type PieceWords,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowProblem,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import type {
  Checked,
  DeclaredPiece,
  DeclaredTrigger,
  JsonSchema,
} from "../app-host/contract.js";
import type { AppHost } from "../app-host/host.js";
import { zodIssues, type Issue } from "../app-host/validation-issues.js";
import { runsCycles } from "../devices/cycles.js";
import type { Devices } from "../devices/devices.js";
import type { View } from "../devices/views.js";
import type { Entities } from "../entities/entities.js";
import type { PlacesModule } from "../places/places.js";
import {
  corePieces,
  deviceCommandOf,
  type CorePiece,
  type CycleTriggerConfig,
  type DeviceStepConfig,
  type EntityTriggerConfig,
  type PressTriggerConfig,
} from "./core-pieces.js";
import { hasTriggerToStepPath } from "./graph.js";
import { namedIn, namedInSchema, type Named } from "./named.js";

// The pieces a workflow is built from: the core's own (core-pieces.ts) and
// those each installed app provides. A graph is checked against them when it
// is saved and again before each run, since an app can go or change in
// between, and so can the rooms, floors, zones, devices and entities its
// configs name.

/** A node's piece, found. */
export type Piece =
  | {
      app: null;
      kind: PieceKind;
      id: string;
      title: Localized;
      config: z.ZodType;
    }
  | {
      app: string;
      kind: "trigger";
      id: string;
      title: Localized;
      schema: JsonSchema;
      trigger: DeclaredTrigger;
    }
  | {
      app: string;
      kind: "condition" | "step";
      id: string;
      title: Localized;
      schema: JsonSchema;
      action: DeclaredPiece;
    };

export type Check = {
  // Why it cannot be saved or run, each tied to its node and the field of
  // its config when there is one.
  problems: WorkflowProblem[];
  // What it may not do on its own.
  warnings: string[];
};

function jsonSchema(schema: z.ZodType) {
  try {
    return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  } catch {
    return {};
  }
}

function safeParse(schema: z.ZodType, value: unknown) {
  try {
    return schema.safeParse(value);
  } catch {
    return undefined;
  }
}

// A node's config against its piece: the core's own schema, or the JSON Schema
// in an app's manifest. What it parses to is what the piece acts on.
function checkConfig(piece: Piece, value: unknown): Checked | undefined {
  if (piece.app !== null) {
    return piece.kind === "trigger"
      ? piece.trigger.config(value)
      : piece.action.input(value);
  }
  const parsed = safeParse(piece.config, value);
  if (!parsed) return undefined;
  return parsed.success
    ? { success: true, data: parsed.data }
    : { success: false, issues: zodIssues(parsed.error.issues, value) };
}

// What a node's config names, by its piece's schema.
function namedBy(piece: Piece, config: unknown): Named[] {
  return piece.app === null
    ? namedIn(piece.config, config)
    : namedInSchema(piece.schema, config);
}

function isRefinementCode(code: unknown): code is WorkflowRefinementCode {
  return workflowRefinementCodes.some((each) => each === code);
}

// A config's issue as a problem: a rule of the core's own by its code, any
// other by what kind of issue it is.
function issueProblem(
  node: string,
  { path, message, rule, ...details }: Issue,
): WorkflowProblem {
  const at = { node, field: pathOf(path) };
  if (isRefinementCode(rule)) {
    return { ...at, code: rule };
  }
  return { ...at, code: "config", ...details };
}

const pathOf = (path: readonly PropertyKey[]) =>
  path.length > 0 ? path.map(String).join(".") : null;

/** What a piece says in the editor's list, from its words in a language. */
function wordsOf(
  localized: PieceWords<Localized> | null | undefined,
  language: Language,
) {
  const words = localized ? pickPieceWords(localized, language) : undefined;
  return {
    sentence: words?.sentence ?? null,
    card: words?.card
      ? { name: words.card.name, specifics: words.card.specifics ?? null }
      : null,
    presets: [...(words?.presets ?? [])],
    icon: words?.icon ?? null,
  };
}

/**
 * A problem as one line for the log, a run's history and an app's failed
 * call: its code, where, and its values. Clients word the code themselves.
 */
export function problemText({ node, field, code, ...values }: WorkflowProblem) {
  const at = [node, field]
    .flatMap((part) =>
      part === null ? [] : [JSON.stringify(part).slice(1, -1)],
    )
    .join(".");
  const shown =
    Object.keys(values).length > 0 ? ` ${JSON.stringify(values)}` : "";
  const line = `${code}${at ? ` at ${at}` : ""}${shown}`;
  return line.replace(
    /[\u007f-\u009f\u2028\u2029]/gu,
    (part) => `\\u${part.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** Why a set of problems keeps a run from starting, for its history. */
export function problemsReason(problems: readonly WorkflowProblem[]) {
  return problems.map(problemText).join("; ");
}

export function createPieces(options: {
  host: Pick<AppHost, "has" | "pieces" | "list" | "manifest">;
  devices: Pick<Devices, "get">;
  places: Pick<PlacesModule, "hasRoom" | "hasFloor" | "hasZone">;
  entities: Pick<Entities, "get" | "list">;
  // Whether an app provides sun times now.
  hasSun: () => boolean;
}) {
  const { host } = options;

  function find(node: Pick<WorkflowNode, "kind" | "app" | "piece">) {
    if (!node.app) {
      const own = (corePieces[node.kind] as Record<string, CorePiece>)[
        node.piece
      ];
      return own && Object.hasOwn(corePieces[node.kind], node.piece)
        ? ({
            app: null,
            kind: node.kind,
            id: node.piece,
            title: own.title,
            config: own.config,
          } satisfies Piece)
        : undefined;
    }
    const pieces = host.pieces().find((each) => each.app === node.app);
    if (!pieces) {
      return undefined;
    }
    if (node.kind === "trigger") {
      const trigger = pieces.triggers.get(node.piece);
      return trigger
        ? ({
            app: node.app,
            kind: "trigger",
            id: trigger.id,
            title: trigger.title,
            schema: trigger.schema,
            trigger,
          } satisfies Piece)
        : undefined;
    }
    const action = (
      node.kind === "condition" ? pieces.conditions : pieces.steps
    ).get(node.piece);
    return action
      ? ({
          app: node.app,
          kind: node.kind,
          id: action.id,
          title: action.title,
          schema: action.schema,
          action,
        } satisfies Piece)
      : undefined;
  }

  // Whether the room, floor, zone, device or entity a config names is still
  // there.
  function exists(named: Named, view: View | undefined) {
    switch (named.kind) {
      case "device":
        return options.devices.get(named.id, view) !== null;
      case "room":
        return options.places.hasRoom(named.id);
      case "floor":
        return options.places.hasFloor(named.id);
      case "zone":
        return options.places.hasZone(named.id);
      case "entity":
        return options.entities
          .list({ type: named.type })
          .some(({ key }) => key === named.id);
    }
  }

  // What a node's config names that is not there, at the field that names
  // it: one it never was, when the workflow is saved, and later one that
  // was removed, which never comes back under its id.
  function namedProblems(
    node: WorkflowNode,
    piece: Piece,
    saving: boolean,
    view: View | undefined,
  ): WorkflowProblem[] {
    const gone = new Map<string, Named>();
    for (const each of namedBy(piece, node.config)) {
      // An app may keep a workflow in its start before it has published what it
      // names, so only one that's gone counts for an entity.
      if (each.kind === "entity" && saving) continue;
      if (!exists(each, view)) {
        gone.set(`${each.field}\u0000${each.kind}\u0000${each.id}`, each);
      }
    }
    return [...gone.values()].map((each) => {
      const at = { node: node.id, field: each.field || null };
      return saving
        ? { ...at, code: "named_missing", kind: each.kind, id: each.id }
        : { ...at, code: "named_removed", kind: each.kind };
    });
  }

  // A device step's command, for the capability of the device it names,
  // and whether that capability can do it by the features its device
  // registered. The device and its capability are checked when the
  // workflow is saved; whether it can do it, before each run too, as a
  // player that registers again without a feature can't do the step.
  function deviceStepProblems(
    node: WorkflowNode,
    config: DeviceStepConfig,
    saving: boolean,
    view: View | undefined,
  ): WorkflowProblem[] {
    const device = options.devices.get(config.device, view);
    const capability = device?.capabilities.find(
      (each) => each.id === config.capability,
    );
    if (!capability) {
      return saving
        ? [
            {
              node: node.id,
              field: "capability",
              code: "capability_missing",
              device: config.device,
              capability: config.capability,
            },
          ]
        : [];
    }
    const definition = capabilityOf(capability.kind);
    const command = definition.command.safeParse(config.command);
    if (!command.success) {
      return zodIssues(command.error.issues, config.command).map(
        ({ path, message, rule, ...details }) => ({
          node: node.id,
          field: pathOf(node.piece === "device" ? ["command", ...path] : path),
          code: "command_unfit",
          capabilityKind: capability.kind,
          ...details,
        }),
      );
    }
    return (
      definition.supports as (features: unknown, command: unknown) => boolean
    )(capability.features, command.data)
      ? []
      : [
          {
            node: node.id,
            field: "device",
            code: "device_cannot",
            device: device!.id,
          },
        ];
  }

  // A press trigger's remote and action, when the workflow is saved.
  function pressTriggerProblem(
    node: WorkflowNode,
    config: PressTriggerConfig,
    view: View | undefined,
  ): WorkflowProblem | undefined {
    const device = options.devices.get(config.device, view);
    const buttons = device?.capabilities.filter(
      (each) =>
        each.kind === "button" &&
        (config.capability === undefined || each.id === config.capability),
    );
    if (!buttons?.length) {
      return {
        node: node.id,
        field: config.capability === undefined ? "device" : "capability",
        code: "button_missing",
        device: config.device,
        ...(config.capability === undefined
          ? {}
          : { capability: config.capability }),
      };
    }
    const { action } = config;
    return action === undefined ||
      buttons.some(
        (button) =>
          button.kind === "button" && button.features.actions.includes(action),
      )
      ? undefined
      : {
          node: node.id,
          field: "action",
          code: "button_action_missing",
          device: device!.id,
          action,
        };
  }

  // A cycle trigger's machine, when the workflow is saved: a device whose
  // programme the core can't tell never starts or finishes.
  function cycleTriggerProblem(
    node: WorkflowNode,
    config: CycleTriggerConfig,
    view: View | undefined,
  ): WorkflowProblem | undefined {
    const device = options.devices.get(config.device, view);
    return !device || runsCycles(device)
      ? undefined
      : {
          node: node.id,
          field: "device",
          code: "device_cannot",
          device: device.id,
        };
  }

  // Whether an installed app brings entities of a type now.
  function brought(type: string) {
    return host
      .list()
      .some((app) => app.provides.entities.some((each) => each.id === type));
  }

  // An entity piece's type, which must be a standard one or one an
  // installed app brings when the workflow is saved. An app's own type
  // that goes later, or a standard one no app brings, waits for one.
  function entityTypeCheck(
    type: string | undefined,
    saving: boolean,
  ): { missing?: string; warning?: string } {
    if (type === undefined || brought(type)) {
      return {};
    }
    return saving && !standardEntityTypes.some((each) => each.id === type)
      ? { missing: type }
      : { warning: `${type} waits for an app that brings it` };
  }

  return {
    find,

    /** The config of a node of the core's own, already known to fit. */
    coreConfig(node: WorkflowNode): unknown {
      const piece = find(node);
      return piece?.app === null ? piece.config.parse(node.config) : undefined;
    },

    /**
     * A node's config as its piece parses it, which is what the piece acts
     * on; none when the piece is gone or the config no longer fits.
     */
    parse<T>(node: WorkflowNode): T | undefined {
      const piece = find(node);
      const result = piece && checkConfig(piece, node.config);
      return result?.success ? (result.data as T) : undefined;
    },

    /**
     * Every piece a workflow may use now, with its config as JSON Schema
     * and the words Automations reads it with, in the client's language.
     */
    list(language: Language): PieceInfo[] {
      const own = (Object.keys(corePieces) as PieceKind[]).flatMap((kind) =>
        Object.entries(corePieces[kind] as Record<string, CorePiece>).map(
          ([piece, { title, config, words, group }]) => ({
            kind,
            app: null,
            id: piece,
            title: picked(title, language),
            config: pickSchemaWords(jsonSchema(config), language),
            ...wordsOf(words, language),
            // The core's own pieces need only the household's access.
            needs: [],
            group: group ?? null,
          }),
        ),
      );
      const apps = host.pieces().flatMap((pieces) => [
        ...[...pieces.triggers.values()].map((trigger) => ({
          kind: "trigger" as const,
          app: pieces.app,
          id: trigger.id,
          title: picked(trigger.title, language),
          config: pickSchemaWords(trigger.schema, language),
          ...wordsOf(trigger.words, language),
          // The client shows the app's icon for its pieces.
          icon: null,
          needs: [...(trigger.needs ?? [])],
          group: null,
        })),
        ...(["condition", "step"] as const).flatMap((kind) =>
          [
            ...(kind === "condition"
              ? pieces.conditions
              : pieces.steps
            ).values(),
          ].map((action) => ({
            kind,
            app: pieces.app,
            id: action.id,
            title: picked(action.title, language),
            config: pickSchemaWords(action.schema, language),
            ...wordsOf(action.words, language),
            icon: null,
            needs: [...(action.needs ?? [])],
            group: null,
          })),
        ),
      ]);
      return [...own, ...apps];
    },

    /** What a graph's nodes name, by the fields their pieces declare. */
    named(graph: WorkflowGraph): Named[] {
      return graph.nodes.flatMap((node) => {
        const piece = find(node);
        return piece ? namedBy(piece, node.config) : [];
      });
    },

    /**
     * What keeps a graph from being saved or from running, and what it may not
     * do on its own: a room, floor, zone, device or entity it names that is
     * gone among them. Saving also checks the commands its device steps send,
     * and each check whether their devices can do them.
     */
    check(
      graph: WorkflowGraph,
      { saving = false, view }: { saving?: boolean; view?: View } = {},
    ): Check {
      const problems: WorkflowProblem[] = [];
      const warnings: string[] = [];
      const ids = new Set<string>();
      for (const node of graph.nodes) {
        if (ids.has(node.id)) {
          problems.push({ node: node.id, field: null, code: "duplicate_node" });
        }
        ids.add(node.id);
      }
      for (const edge of graph.edges) {
        for (const end of [edge.from, edge.to]) {
          if (!ids.has(end)) {
            problems.push({
              node: null,
              field: null,
              code: "edge_to_nothing",
              end,
            });
          }
        }
      }
      for (const node of graph.nodes) {
        const piece = find(node);
        if (!piece) {
          const at = { node: node.id, field: null };
          problems.push(
            node.app && !host.has(node.app)
              ? { ...at, code: "app_missing", app: node.app }
              : {
                  ...at,
                  code: "piece_missing",
                  app: node.app ?? null,
                  kind: node.kind,
                  piece: node.piece,
                },
          );
          continue;
        }
        const config = checkConfig(piece, node.config);
        if (!config?.success) {
          problems.push(
            ...(config && !config.broken
              ? config.issues.map((issue) => issueProblem(node.id, issue))
              : [
                  {
                    node: node.id,
                    field: null,
                    code: "schema_failed" as const,
                  },
                ]),
          );
          continue;
        }
        const named = namedProblems(node, piece, saving, view);
        if (named.length > 0) {
          problems.push(...named);
          continue;
        }
        const sent =
          piece.app === null && node.kind === "step"
            ? deviceCommandOf(piece.id, config.data)
            : undefined;
        if (sent) {
          problems.push(...deviceStepProblems(node, sent, saving, view));
        }
        if (
          piece.app === null &&
          node.kind === "trigger" &&
          piece.id === "press" &&
          saving
        ) {
          const problem = pressTriggerProblem(
            node,
            config.data as PressTriggerConfig,
            view,
          );
          if (problem) {
            problems.push(problem);
          }
        }
        if (
          piece.app === null &&
          node.kind === "trigger" &&
          piece.id === "cycle" &&
          saving
        ) {
          const problem = cycleTriggerProblem(
            node,
            config.data as CycleTriggerConfig,
            view,
          );
          if (problem) {
            problems.push(problem);
          }
        }
        if (piece.app === null && piece.id === "entity") {
          const { type, app, key } = config.data as EntityTriggerConfig;
          const { missing, warning } = entityTypeCheck(type, saving);
          if (missing) {
            problems.push({
              node: node.id,
              field: "type",
              code: "entity_type_missing",
              type: missing,
            });
          }
          if (!saving && app !== undefined && key !== undefined) {
            const entity = options.entities.get(app, key);
            if (
              entity === null ||
              (type !== undefined && entity.type !== type)
            ) {
              problems.push({
                node: node.id,
                field: "key",
                code: "named_removed",
                kind: "entity",
              });
            }
          }
          if (warning) {
            warnings.push(`${node.piece}: ${warning}`);
          }
        }
        if (
          piece.app === null &&
          node.kind === "trigger" &&
          piece.id === "sun"
        ) {
          if (!options.hasSun()) {
            warnings.push(
              "Sunrise and sunset wait for an app that knows the sun, such as Weather",
            );
          }
        }
        if (
          piece.app !== null &&
          piece.kind === "step" &&
          !householdTiers.includes(piece.action.tier)
        ) {
          warnings.push(
            `${piece.id} needs a person's approval each time, so a workflow can't run it`,
          );
        }
      }
      const has = (kind: PieceKind) =>
        graph.nodes.some((node) => node.kind === kind);
      const whole = (code: "no_trigger" | "no_step" | "no_path") =>
        problems.push({ node: null, field: null, code });
      if (!has("trigger")) {
        whole("no_trigger");
      }
      if (!has("step")) {
        whole("no_step");
      }
      if (has("trigger") && has("step") && !hasTriggerToStepPath(graph)) {
        whole("no_path");
      }
      return { problems, warnings: [...new Set(warnings)] };
    },
  };
}

export type Pieces = ReturnType<typeof createPieces>;
