import { isDeepStrictEqual } from "node:util";

import {
  aiAssistantPermission,
  assertDriverProblems,
  assertLanPermissions,
  lanRanges,
  appManifestSchema,
  assistantAppId,
  capabilityKinds,
  notUnderstoodIssues,
  sentenceIssues,
  assistantOfferOf,
  deviceActionActivitySchema,
  isLocalized,
  pieceWordsProblems,
  pickSchemaWords,
  roomSectionKinds,
  schemaWordsProblems,
  sameSchema,
  standardEntityTypes,
  tierSchema,
  tileShapeProblemsOf,
  widgetEntityType,
  type AppDefinition,
  type AiOfferInfo,
  type ConfigIssue,
  type AssistantOffer,
  type DeviceActionActivity,
  type Localized,
  type StaticManifest,
  type Tier,
  type WidgetDefinition,
} from "@meetsanctum/app-sdk";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import { z } from "zod";

// The protocol that brought ranges of ports (lan:tcp:<from>-<to>).
const lanRangesProtocol = 18;

// What the core knows of an app, from its static manifest: the core checks
// every call across the line between it and the app with the JSON Schemas
// there, and never with the app's own zod objects, which parse inside the
// app's container. So a refinement only the app can run still holds, and what
// the core keeps needs nothing of the app's code.

// Formats aren't checked, since zod writes a pattern beside each one, and
// patterns are JavaScript's own. A default fills in what its field leaves out,
// on a copy of the value checked. Only what a value owns counts, so `constructor`
// in a schema doesn't read what every object inherits.
const ajv = new Ajv2020({
  strict: false,
  allErrors: true,
  useDefaults: true,
  validateFormats: false,
  unicodeRegExp: false,
  ownProperties: true,
});
const schemaKeys = new WeakMap<object, string>();
let nextSchemaKey = 0;

// A schema's titles and labels may come in several languages, but a JSON
// Schema's title is one string to Ajv, so it checks with the English ones.
const englishSchemas = new WeakMap<object, object>();
function englishOf(schema: object) {
  let english = englishSchemas.get(schema);
  if (!english) {
    english = pickSchemaWords(schema, "en");
    englishSchemas.set(schema, english);
    englishSchemas.set(english, english);
  }
  return english;
}

// Why a value did not pass: where, in English words for the log, and as a
// code with its limit, which clients word (WorkflowProblem). `rule` is the
// code a rule of the core's own carries in its params.
export type Issue = {
  path: (string | number)[];
  message: string;
  issue: ConfigIssue;
  limit?: number;
  rule?: string;
};
export type Checked =
  | { success: true; data: unknown }
  // `broken`: the schema failed, so this says nothing about the value.
  | { success: false; issues: Issue[]; broken?: true };
export type SchemaCheck = (value: unknown) => Checked;
export type JsonSchema = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonSchema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A local JSON pointer, including the root, within one manifest schema. */
export function schemaAt(root: object, pointer: string): unknown {
  return pointer
    .split("/")
    .slice(1)
    .reduce<unknown>(
      (value, key) =>
        typeof value === "object" && value !== null
          ? (value as JsonSchema)[key.replace(/~1/g, "/").replace(/~0/g, "~")]
          : undefined,
      root,
    );
}

const failed = (message: string): Checked => ({
  success: false,
  issues: [{ path: [], message, issue: "invalid" }],
});

const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

// What Ajv's keyword says, as an issue's code and limit.
function ajvIssue(
  keyword: string,
  params: Record<string, unknown>,
): Pick<Issue, "issue" | "limit"> {
  switch (keyword) {
    case "required":
      return { issue: "required" };
    case "type":
      return { issue: "type" };
    case "minimum":
    case "exclusiveMinimum":
    case "minLength":
    case "minItems":
    case "minProperties":
      return { issue: "too_small", limit: finite(params.limit) };
    case "maximum":
    case "exclusiveMaximum":
    case "maxLength":
    case "maxItems":
    case "maxProperties":
      return { issue: "too_big", limit: finite(params.limit) };
    case "enum":
    case "const":
      return { issue: "choice" };
    case "pattern":
    case "format":
      return { issue: "format" };
    case "additionalProperties":
    case "unevaluatedProperties":
      return { issue: "unknown_field" };
    default:
      return { issue: "invalid" };
  }
}

const valueAt = (value: unknown, path: readonly PropertyKey[]) =>
  path.reduce<unknown>(
    (at, key) =>
      typeof at === "object" && at !== null && Object.hasOwn(at, key)
        ? (at as Record<PropertyKey, unknown>)[key]
        : undefined,
    value,
  );

/**
 * A zod schema's issues for the value it checked, with their codes: a field
 * left out is required, not of the wrong type, and a rule of the core's own
 * says its code in its params.
 */
export function zodIssues(
  issues: readonly z.core.$ZodIssue[],
  value: unknown,
): Issue[] {
  return issues.map((each) => {
    const path = each.path.map((part) =>
      typeof part === "number" ? part : String(part),
    );
    const base = { path, message: each.message };
    switch (each.code) {
      case "invalid_type":
        return {
          ...base,
          issue: valueAt(value, path) === undefined ? "required" : "type",
        };
      case "too_small":
        return {
          ...base,
          issue: "too_small",
          limit: finite(Number(each.minimum)),
        };
      case "too_big":
        return {
          ...base,
          issue: "too_big",
          limit: finite(Number(each.maximum)),
        };
      case "invalid_value":
        return { ...base, issue: "choice" };
      case "invalid_format":
        return { ...base, issue: "format" };
      case "unrecognized_keys":
        return {
          ...base,
          path: each.keys[0] === undefined ? path : [...path, each.keys[0]],
          issue: "unknown_field",
        };
      case "custom": {
        const rule = (each.params as { code?: unknown } | undefined)?.code;
        return {
          ...base,
          issue: "invalid",
          ...(typeof rule === "string" ? { rule } : {}),
        };
      }
      default:
        return { ...base, issue: "invalid" };
    }
  });
}

function issuesOf(errors: NonNullable<ValidateFunction["errors"]>): Issue[] {
  const byPath = new Map<string, Issue>();
  for (const { instancePath, keyword, params, message } of errors) {
    const missing =
      keyword === "required"
        ? [String(params.missingProperty)]
        : keyword === "additionalProperties"
          ? [String(params.additionalProperty)]
          : [];
    const path = [
      ...instancePath
        .split("/")
        .slice(1)
        .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
        .map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
      ...missing,
    ];
    // A union's options each say why they refuse: the first says enough.
    const key = JSON.stringify(path);
    if (!byPath.has(key)) {
      byPath.set(key, {
        path,
        message: message ?? "It does not fit",
        ...ajvIssue(keyword, params as Record<string, unknown>),
      });
    }
  }
  return [...byPath.values()];
}

// Ajv fills object and tuple defaults, but deliberately skips defaults inside
// unions. Check each option on its own copy so only the matching branch's
// defaults reach the value. No app code runs to resolve any of them.
// The references being followed, innermost last. Checks run to the end without
// waiting, so one list serves them all.
const following: Array<{ target: string; value: unknown }> = [];

function fillDefaults(
  root: object,
  schema: JsonSchema,
  pointer: string,
  value: unknown,
): unknown {
  if (value === undefined) value = structuredClone(schema.default);
  if (
    value !== undefined &&
    typeof schema.$ref === "string" &&
    schema.$ref.startsWith("#")
  ) {
    const target = decodeURIComponent(schema.$ref.slice(1));
    // The same reference with the same value again gets nowhere. Going on would
    // fill the stack, and again at every level on the way back: seconds on a
    // Pi, for a schema that refers to itself without end.
    const again = following.some(
      (each) => each.target === target && isDeepStrictEqual(each.value, value),
    );
    if (!again) {
      following.push({ target, value });
      try {
        const checked = schemaCheck(root, target)(value);
        if (checked.success) value = checked.data;
      } finally {
        following.pop();
      }
    }
  }
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    const options = schema[key];
    if (!Array.isArray(options)) continue;
    for (const [index, option] of options.entries()) {
      if (!isRecord(option)) continue;
      const checked = schemaCheck(root, `${pointer}/${key}/${index}`)(value);
      if (checked.success) {
        value = checked.data;
        if (key !== "allOf") break;
      }
    }
  }
  if (value === undefined) return value;
  const visit = (child: unknown, atSchema: string[], each: unknown) =>
    isRecord(child)
      ? fillDefaults(
          root,
          child,
          pointer +
            atSchema
              .map(
                (part) => `/${part.replace(/~/g, "~0").replace(/\//g, "~1")}`,
              )
              .join(""),
          each,
        )
      : each;
  if (isRecord(value)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    for (const [key, child] of Object.entries(properties)) {
      // Only what the value owns: `__proto__` or `constructor` in a schema must
      // not lead to what every object inherits.
      const own = Object.hasOwn(value, key) ? value[key] : undefined;
      const each = visit(child, ["properties", key], own);
      if (each !== undefined) {
        Object.defineProperty(value, key, {
          value: each,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(properties, key)) {
        value[key] = visit(
          schema.additionalProperties,
          ["additionalProperties"],
          value[key],
        );
      }
    }
  } else if (Array.isArray(value)) {
    const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : [];
    for (const [index, child] of prefix.entries()) {
      const each = visit(child, ["prefixItems", String(index)], value[index]);
      if (each !== undefined) value[index] = each;
    }
    for (let index = prefix.length; index < value.length; index++) {
      value[index] = visit(schema.items, ["items"], value[index]);
    }
  }
  return value;
}

/** A check against a JSON Schema from a manifest, compiled when first used. */
export function schemaCheck(manifestSchema: object, pointer = ""): SchemaCheck {
  let validate: ValidateFunction | undefined;
  return (value) => {
    const schema = englishOf(manifestSchema);
    try {
      if (!validate && pointer) {
        // A union option may refer to definitions elsewhere in its schema.
        // Compile it in that schema's scope, not as a separate document.
        let key = schemaKeys.get(schema);
        if (!key) {
          key = `urn:sanctum:schema:${nextSchemaKey++}`;
          ajv.addSchema(schema, key);
          schemaKeys.set(schema, key);
        }
        validate = ajv.getSchema(
          `${key}#${encodeURI(pointer).replace(/#/g, "%23")}`,
        );
        if (!validate) {
          return {
            ...failed("Its schema could not be found"),
            broken: true,
          };
        }
      }
      validate ??= ajv.compile(schema);
    } catch (error) {
      return {
        ...failed(
          `Its schema failed (${error instanceof Error ? error.message : String(error)})`,
        ),
        broken: true,
      };
    }
    let data: unknown;
    try {
      data = structuredClone(value);
    } catch {
      return failed("It isn't plain data");
    }
    // A schema that refers to itself without end overflows the stack here.
    try {
      const current = schemaAt(schema, pointer);
      if (isRecord(current)) {
        data = fillDefaults(schema, current, pointer, data);
      }
      return validate(data)
        ? { success: true, data }
        : { success: false, issues: issuesOf(validate.errors ?? []) };
    } catch (error) {
      return {
        ...failed(
          `Its schema failed (${error instanceof Error ? error.message : String(error)})`,
        ),
        broken: true,
      };
    }
  };
}

// The core's own zod objects, as a check like any other.
function zodCheck(schema: z.ZodType): SchemaCheck {
  return (value) => {
    const parsed = schema.safeParse(value);
    return parsed.success
      ? { success: true, data: parsed.data }
      : { success: false, issues: zodIssues(parsed.error.issues, value) };
  };
}

/** An action as its manifest declares it. */
export type DeclaredAction = {
  id: string;
  title: Localized;
  tier: Tier;
  input: SchemaCheck;
  output: SchemaCheck;
  // Its input's JSON Schema, for a workflow piece's config.
  schema: JsonSchema;
  // A person's or a shared device's call opens a turn (models/turns.ts).
  turn: boolean;
  // The app's own device a call acts on, by its input's `device`, and what
  // Activity says a call did.
  aboutDevice: DeviceActionActivity | null;
  // The standard type whose entities it runs, with their input, or null.
  runs: string | null;
};

/** A workflow trigger as its manifest declares it. */
export type DeclaredTrigger = {
  id: string;
  title: Localized;
  // The app's event that fires it.
  event: string;
  config: SchemaCheck;
  schema: JsonSchema;
  words: StaticManifest["provides"]["triggers"][number]["words"];
  needs: readonly string[];
};

/** A workflow condition or step: an action of the app's, with its words. */
export type DeclaredPiece = DeclaredAction & {
  words: StaticManifest["provides"]["steps"][number]["words"];
  needs: readonly string[];
};

/** One app's workflow pieces, as the Workflows module looks them up. */
export type AppPieces = {
  app: string;
  triggers: ReadonlyMap<string, DeclaredTrigger>;
  conditions: ReadonlyMap<string, DeclaredPiece>;
  steps: ReadonlyMap<string, DeclaredPiece>;
};

/** A type of entity an app may publish, with the check its state must pass. */
export type DeclaredEntityType = { id: string; state: SchemaCheck };

/**
 * What an app offers AI agents: one of its actions, or an entity type it
 * provides, which counts as reading. The household switches each by its id.
 */
export type DeclaredOffer = AssistantOffer & {
  id: string;
  kind: "action" | "entity";
  title: Localized;
  tier: AiOfferInfo["tier"];
  needs: readonly string[];
};

export type AppContract = {
  actions: ReadonlyMap<string, DeclaredAction>;
  events: ReadonlyMap<string, SchemaCheck>;
  entityTypes: ReadonlyMap<string, DeclaredEntityType>;
  pieces: AppPieces;
  offers: ReadonlyMap<string, DeclaredOffer>;
};

// What the app offers AI agents. A standard type's offer is the core's own,
// whatever copy of the SDK the app brought, and an action outside the
// everyday tiers is no offer, since an AI agent may never run it.
function offersOf(manifest: StaticManifest) {
  const offers = new Map<string, DeclaredOffer>();
  const add = (offer: DeclaredOffer) => {
    if (offers.has(offer.id)) {
      throw new Error(`It offers AI agents two things as ${offer.id}`);
    }
    offers.set(offer.id, offer);
  };
  for (const action of manifest.actions) {
    const offer = assistantOfferOf(action.assistant);
    if (!offer || (action.tier !== "read" && action.tier !== "write")) continue;
    add({
      ...offer,
      id: action.id,
      kind: "action",
      title: action.title,
      tier: action.tier,
      needs: offer.needs ?? [],
    });
  }
  for (const type of manifest.provides.entities) {
    const standard = standardEntityTypes.find((each) => each.id === type.id);
    const offer = standard
      ? (standard.assistant ?? null)
      : assistantOfferOf(type.assistant);
    if (!offer) continue;
    add({
      ...offer,
      id: type.id,
      kind: "entity",
      title: type.title,
      tier: "read",
      needs: offer.needs ?? [],
    });
  }
  return offers;
}

// An action that runs a type's entities runs a standard type with a run that
// the app provides, read or write, answering the type's run output and, when
// it's offered to AI agents, needing the type's switch, one action for each
// type, as the SDK checks (entity-runs.ts): readers such as the run tool
// trust it.
function assertRuns(manifest: StaticManifest) {
  const provided = new Set(manifest.provides.entities.map(({ id }) => id));
  const ran = new Set<string>();
  for (const action of manifest.actions) {
    if (action.runs === undefined) continue;
    const type = standardEntityTypes.find((each) => each.id === action.runs);
    const offer = assistantOfferOf(action.assistant);
    if (
      !type?.run ||
      !provided.has(type.id) ||
      (action.tier !== "read" && action.tier !== "write") ||
      !sameSchema(type.run.output, action.output) ||
      (offer && !offer.needs?.includes(type.id)) ||
      ran.has(type.id)
    ) {
      throw new Error(`Its action ${action.id} can't run ${action.runs}`);
    }
    ran.add(type.id);
  }
}

// A card's checks and buttons must run the app's own read or write actions
// with an input they take (widgets.ts), read here from the manifest.
function widgetState(widget: WidgetDefinition, manifest: StaticManifest) {
  const app = {
    pages: manifest.pages,
    actions: manifest.actions.map((action) => {
      const input = schemaCheck(action.input);
      return {
        id: action.id,
        tier: action.tier,
        input: { safeParse: (value: unknown) => input(value) },
      };
    }),
  } as unknown as Pick<AppDefinition, "actions" | "pages">;
  return zodCheck(widgetEntityType(widget, app).state);
}

// JSON has no way to say an input may be left out altogether, so that is the
// app's own schema to judge.
function inputCheck(schema: object): SchemaCheck {
  const check = schemaCheck(schema);
  return (value) =>
    value === undefined ? { success: true, data: value } : check(value);
}

export function contractOf(manifest: StaticManifest): AppContract {
  // Requests go to Sanctum's Assistant alone: one household voice.
  if (manifest.requests) {
    if (manifest.id !== assistantAppId) {
      throw new Error("Only Sanctum's Assistant answers requests");
    }
    if (!manifest.permissions.some(({ id }) => id === aiAssistantPermission)) {
      throw new Error(
        `The Assistant's request handler needs ${aiAssistantPermission}`,
      );
    }
  }
  // So do the sentences smart speakers understand, which must fit what
  // speech recognition can learn in a large home.
  if ("sentences" in manifest && manifest.sentences !== undefined) {
    if (manifest.id !== assistantAppId || !manifest.requests) {
      throw new Error("Only Sanctum's Assistant brings sentences");
    }
    const issues = sentenceIssues(manifest.sentences);
    if (issues.length > 0) throw new Error(issues.join("; "));
  }
  if ("notUnderstood" in manifest && manifest.notUnderstood !== undefined) {
    if (manifest.id !== assistantAppId || !manifest.requests) {
      throw new Error(
        "Only Sanctum's Assistant says what it didn't understand",
      );
    }
    const issues = notUnderstoodIssues(
      manifest.notUnderstood,
      "sentences" in manifest ? manifest.sentences : undefined,
    );
    if (issues.length > 0) throw new Error(issues.join("; "));
  }
  const actions = new Map<string, DeclaredAction>(
    manifest.actions.map((action) => [
      action.id,
      {
        id: action.id,
        title: action.title,
        tier: action.tier,
        input: inputCheck(action.input),
        output: schemaCheck(action.output),
        schema: action.input as JsonSchema,
        turn: action.turn === true,
        aboutDevice: action.aboutDevice ?? null,
        runs: action.runs ?? null,
      },
    ]),
  );
  assertRuns(manifest);
  const piece = ({
    id,
    words,
    needs,
  }: StaticManifest["provides"]["steps"][number]): [string, DeclaredPiece] => {
    const action = actions.get(id);
    if (!action) throw new Error(`Its piece ${id} is not one of its actions`);
    return [id, { ...action, words, needs }];
  };
  const entityTypes = new Map<string, DeclaredEntityType>();
  const runners = new Map(
    [...actions.values()].flatMap((action) =>
      action.runs ? [[action.runs, action.input] as const] : [],
    ),
  );
  for (const type of manifest.provides.entities) {
    // The core's own definition for a standard type, whatever copy of the
    // SDK the app brought.
    const standard = standardEntityTypes.find((each) => each.id === type.id);
    const state = standard ? zodCheck(standard.state) : schemaCheck(type.state);
    const runnerInput = runners.get(type.id);
    entityTypes.set(type.id, {
      id: type.id,
      state: runnerInput
        ? (value) => {
            const checked = state(value);
            if (!checked.success) return checked;
            const input = runnerInput(
              (checked.data as { input: unknown }).input,
            );
            if (input.success) return checked;
            return {
              ...input,
              issues: input.issues.map((issue) => ({
                ...issue,
                path: ["input", ...issue.path],
              })),
            };
          }
        : state,
    });
  }
  for (const widget of manifest.provides.widgets) {
    entityTypes.set(widget.id, {
      id: widget.id,
      state: widgetState(widget as unknown as WidgetDefinition, manifest),
    });
  }
  return {
    actions,
    events: new Map(
      manifest.events.map((event) => [event.id, schemaCheck(event.payload)]),
    ),
    entityTypes,
    pieces: {
      app: manifest.id,
      triggers: new Map(
        manifest.provides.triggers.map((trigger) => [
          trigger.id,
          {
            id: trigger.id,
            title: trigger.title,
            event: trigger.event,
            config: schemaCheck(trigger.config),
            schema: trigger.config as JsonSchema,
            words: trigger.words,
            needs: trigger.needs,
          },
        ]),
      ),
      conditions: new Map(manifest.provides.conditions.map(piece)),
      steps: new Map(manifest.provides.steps.map(piece)),
    },
    offers: offersOf(manifest),
  };
}

const named = z.looseObject({ id: z.string() });
// A JSON Schema, whose titles and choices' labels are words.
const schema = z.looseObject({}).superRefine((each, ctx) => {
  for (const message of schemaWordsProblems(each)) {
    ctx.addIssue({ code: "custom", message });
  }
});
// Words in each language an app has them in, English at least.
const words = z.custom<Localized>((value) => isLocalized(value, () => true));
const pieceText = z.custom<Localized>((value) => isLocalized(value));
const pieceCard = z.looseObject({
  name: pieceText,
  specifics: pieceText.optional(),
});
const pieceWords = z
  .looseObject({
    icon: z.string().optional(),
    sentence: pieceText.optional(),
    card: pieceCard.optional(),
    presets: z
      .array(
        z.looseObject({
          title: pieceText,
          sentence: pieceText.optional(),
          card: pieceCard.optional(),
          icon: z.string().optional(),
          deviceKind: z.enum(capabilityKinds).optional(),
          config: z.record(z.string(), z.unknown()),
        }),
      )
      .optional(),
    preview: z.record(z.string(), pieceText).optional(),
  })
  .superRefine((each, ctx) => {
    for (const message of pieceWordsProblems(each)) {
      ctx.addIssue({ code: "custom", message });
    }
  });
const workflowPiece = named.extend({
  needs: z.array(z.string()),
  words: pieceWords.nullish(),
});
export const manifestPermissions = z.array(
  named.extend({ reason: words, asked: words.nullish() }),
);
const settingWords = z
  .looseObject({
    title: words,
    description: words.optional(),
    enum: z.array(z.string()).optional(),
    options: z.custom<JsonSchema>(isRecord).optional(),
  })
  .superRefine((setting, ctx) => {
    for (const value of setting.enum ?? []) {
      if (!words.safeParse(setting.options?.[value]).success) {
        ctx.addIssue({
          code: "custom",
          path: ["options", value],
          message: "Expected a label for this choice",
        });
      }
    }
  });

// What the core reads of a manifest. The rest passes through as it is.
const manifestShape = z.looseObject({
  id: z.string(),
  name: words,
  // Missing from a manifest written before apps had summaries.
  summary: words.nullish(),
  version: z.string(),
  oldestPage: appManifestSchema.shape.version.optional(),
  pages: z.array(z.string()),
  driver: z.looseObject({ hooks: z.array(z.string()) }).nullable(),
  requests: z.literal(true).optional(),
  settings: z
    .looseObject({ properties: z.record(z.string(), settingWords) })
    .nullable(),
  permissions: manifestPermissions,
  actions: z.array(
    named.extend({
      title: words,
      tier: tierSchema,
      input: schema,
      output: schema,
      turn: z.boolean().optional(),
      aboutDevice: deviceActionActivitySchema.optional(),
      runs: z.string().optional(),
    }),
  ),
  events: z.array(named.extend({ payload: schema })),
  provides: z.looseObject({
    entities: z.array(named.extend({ title: words, state: schema })),
    widgets: z.array(named.extend({ title: words })),
    roomSections: z.array(
      named.extend({
        title: words,
        preview: z.array(z.looseObject({ name: words })).nullish(),
        entityType: z.string(),
        kind: z.enum(roomSectionKinds),
        order: z.number(),
        press: z.looseObject({ action: z.string() }),
      }),
    ),
    devicePages: z.array(named.extend({ title: words })),
    triggers: z.array(
      workflowPiece.extend({
        title: words,
        event: z.string(),
        config: schema,
      }),
    ),
    conditions: z.array(workflowPiece),
    steps: z.array(workflowPiece),
  }),
});

/** A manifest read from a package, before the core uses any of its parts. */
export function checkManifest(manifest: StaticManifest): StaticManifest {
  // A file can say anything: one with parts missing keeps its own package from
  // installing, rather than failing later for every client.
  const shape = manifestShape.safeParse(manifest);
  if (!shape.success) {
    throw new Error(
      `its manifest is incomplete: ${z.prettifyError(shape.error)}`,
    );
  }
  if (manifest.driver) {
    assertDriverProblems(manifest.driver, manifest.driver.hooks);
  }
  // What its network may reach rests on these, so the core checks them
  // itself rather than trust the app's own build. Ranges, and the cap on how
  // many it asks for, came with protocol 18: an older package only has to
  // fit the manager's limit on what's granted at a time, and one that names
  // a range was built for a core that read it as no port, so a grant saved
  // for it then never meant those ports.
  const lan = manifest.permissions.map((each) => each.id);
  const knowsRanges = manifest.protocol >= lanRangesProtocol;
  if (!knowsRanges && lanRanges(lan).some(({ from, to }) => from < to)) {
    throw new Error(
      `its manifest asks for a range of ports, which needs protocol ${lanRangesProtocol}`,
    );
  }
  assertLanPermissions(lan, { limitCount: knowsRanges });
  checkPieces(manifest);
  return manifest;
}

// What defineApp checks where the manifest is made that the manifest alone can
// show, since the core reads nothing else of an app: no two of a kind with one
// id, and a room section over a type the app provides in the tile shape, pressed
// with one of its own read or write actions.
function checkPieces(manifest: StaticManifest) {
  const { actions, events, pages, permissions, provides } = manifest;
  const kinds: [string, readonly string[]][] = [
    ["action", actions.map(({ id }) => id)],
    ["event", events.map(({ id }) => id)],
    ["page", pages],
    ["permission", permissions.map(({ id }) => id)],
    ["entity type", provides.entities.map(({ id }) => id)],
    ["widget", provides.widgets.map(({ id }) => id)],
  ];
  for (const [kind, ids] of kinds) {
    const seen = new Set<string>();
    const twice = ids.find((id) => {
      if (seen.has(id)) return true;
      seen.add(id);
      return false;
    });
    if (twice !== undefined) {
      throw new Error(`its manifest has two of its ${kind}s called ${twice}`);
    }
  }
  if (provides.roomSections.length > 1) {
    throw new Error("its manifest has more than one room section");
  }
  for (const section of provides.roomSections) {
    const type = provides.entities.find(({ id }) => id === section.entityType);
    if (!type) {
      throw new Error(
        `its room section ${section.id} shows ${section.entityType}, which it doesn't provide`,
      );
    }
    const problems = tileShapeProblemsOf(type.state);
    if (problems.length > 0) {
      throw new Error(
        `its room section ${section.id} shows ${type.id}, but ${problems.join(", ")}`,
      );
    }
    const press = actions.find(({ id }) => id === section.press.action);
    if (!press || (press.tier !== "read" && press.tier !== "write")) {
      throw new Error(
        `its room section ${section.id} is pressed with ${section.press.action}, which must be one of its read or write actions`,
      );
    }
  }
}

/** Why a value did not pass, as one line for the log. */
export function issuesText(issues: readonly Issue[]) {
  return issues
    .map(({ path, message }) =>
      path.length > 0 ? `${path.join(".")}: ${message}` : message,
    )
    .join("; ");
}
