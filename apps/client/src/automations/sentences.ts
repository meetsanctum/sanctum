import {
  capabilities,
  deviceCategories,
  deviceCategoryOf,
  deviceCategoryTitle,
  stateOperators,
  type CapabilityInfo,
  type Language,
  type PieceInfo,
  type PiecePreset,
  type StateOperator,
  type Weekday,
  type WorkflowNode,
} from "@meetsanctum/app-sdk";
import { pressLabel } from "@meetsanctum/ui-sdk";

import { compare, date, list, number } from "@meetsanctum/app-sdk/words";

import { automationsWords } from "./words";

/**
 * Whether a capability fits a device field: the state it compares, the
 * value it compares it with where it can't have every one, and the command
 * a step sends, which it must be able to do by the features its device
 * registered, as the core checks when the step is saved. A thermostat is
 * only in the modes it has, so "Is off" passes by one that can't be turned
 * off; and it heats or cools only where it has that side, so "Starts
 * cooling" passes by a heater.
 */
export function matchesCapability(
  capability: CapabilityInfo,
  kinds: readonly string[],
  field: unknown,
  command?: Record<string, unknown>,
  value?: unknown,
  operator?: unknown,
): boolean {
  if (!kinds.includes(capability.kind)) return false;
  if (field === "on" && capability.kind === "media") {
    return capability.features.power;
  }
  if (
    field === "mode" &&
    operator === "equals" &&
    capability.kind === "thermostat" &&
    typeof value === "string" &&
    !(capability.features.modes as readonly string[]).includes(value)
  ) {
    return false;
  }
  if (
    field === "action" &&
    capability.kind === "thermostat" &&
    ((value === "heating" && !capability.features.heat) ||
      (value === "cooling" && !capability.features.cool))
  ) {
    return false;
  }
  if (command === undefined) return true;
  const definition = capabilities[capability.kind];
  const parsed = definition.command.safeParse(command);
  return (
    parsed.success &&
    (definition.supports as (features: unknown, command: unknown) => boolean)(
      capability.features,
      parsed.data,
    )
  );
}

// How Automations reads a piece: its sentence or a trigger's card, with a
// token for each field it names, worded from the markers the field's JSON
// Schema carries. The client knows no piece by its id; the sentences,
// presets and schemas all come from the core.

/** One field of a piece's config, as JSON Schema with its markers. */
export type FieldSchema = Record<string, unknown>;

/** What the home calls the things a config names, by their ids. */
export type Names = {
  room(id: string): string | undefined;
  floor(id: string): string | undefined;
  zone(id: string): string | undefined;
  device(id: string): { name: string; kinds: string[] } | undefined;
  entity(type: string, key: string): string | undefined;
  app(id: string): string | undefined;
  /** A schedule's time of day as the home writes it: 07:30, or 7:30 AM. */
  time(wall: string): string;
  /** A temperature in degrees Celsius as the home shows it: 21°, or 70°. */
  temperature(celsius: number): string;
};

/** A value in a sentence; missing when a required one is not set or gone. */
export type Token = { field: string; text: string; missing: boolean };
export type Part = string | Token;

export type FieldKind =
  | { kind: "names"; names: "room" | "floor" | "zone" | "device" }
  | { kind: "partOf"; of: string }
  | { kind: "entityOf"; type: string }
  | { kind: "place" }
  | { kind: "timeOfDay" }
  | { kind: "days" }
  | { kind: "offsetMinutes" }
  | { kind: "minutes" }
  | { kind: "lux" }
  | { kind: "percent" }
  | { kind: "temperature" }
  | { kind: "choice"; labels: Record<string, string> }
  | { kind: "boolean" }
  | { kind: "number"; minimum?: number; maximum?: number }
  | { kind: "options"; options: string[] }
  | { kind: "text" }
  | { kind: "other" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A piece's config fields, by name. */
export function fieldsOf(schema: unknown): Record<string, FieldSchema> {
  return isRecord(schema) && isRecord(schema.properties)
    ? (schema.properties as Record<string, FieldSchema>)
    : {};
}

export function requiredOf(schema: unknown): string[] {
  return isRecord(schema) && Array.isArray(schema.required)
    ? (schema.required as string[])
    : [];
}

const isOperators = (values: unknown[]) =>
  values.length > 0 &&
  values.every((value) => stateOperators.includes(value as StateOperator));

/**
 * What a field is, by the marker its schema carries, else by its type. A
 * state's operators are worded in the language: "is below".
 */
export function fieldKind(language: Language, field: FieldSchema): FieldKind {
  if (
    field.names === "room" ||
    field.names === "floor" ||
    field.names === "zone" ||
    field.names === "device"
  ) {
    return { kind: "names", names: field.names };
  }
  if (typeof field.partOf === "string")
    return { kind: "partOf", of: field.partOf };
  if (typeof field.entityOf === "string") {
    return { kind: "entityOf", type: field.entityOf };
  }
  if (field.place === true) return { kind: "place" };
  if (field.timeOfDay === true) return { kind: "timeOfDay" };
  if (field.days === true) return { kind: "days" };
  if (field.offsetMinutes === true) return { kind: "offsetMinutes" };
  if (field.minutes === true) return { kind: "minutes" };
  if (field.lux === true) return { kind: "lux" };
  if (field.percent === true) return { kind: "percent" };
  if (field.temperature === true) return { kind: "temperature" };
  if (isRecord(field.labels)) {
    return { kind: "choice", labels: field.labels as Record<string, string> };
  }
  if (field.type === "boolean") return { kind: "boolean" };
  if (field.type === "integer" || field.type === "number") {
    return {
      kind: "number",
      ...(typeof field.minimum === "number" && { minimum: field.minimum }),
      ...(typeof field.maximum === "number" && { maximum: field.maximum }),
    };
  }
  if (Array.isArray(field.enum)) {
    if (isOperators(field.enum)) {
      return {
        kind: "choice",
        labels: Object.fromEntries(
          (field.enum as StateOperator[]).map((value) => [
            value,
            automationsWords[language].operators[value],
          ]),
        ),
      };
    }
    return { kind: "options", options: field.enum.map(String) };
  }
  if (field.type === "string") return { kind: "text" };
  return { kind: "other" };
}

export const weekOrder: readonly Weekday[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];
const sameDays = (days: readonly Weekday[], than: readonly Weekday[]) =>
  days.length === than.length && than.every((day) => days.includes(day));
export const weekdaysOnly: readonly Weekday[] = weekOrder.slice(0, 5);
export const weekendsOnly: readonly Weekday[] = weekOrder.slice(5);

/** A day's short name, such as Mon: 5 January 2026 was a Monday. */
export function shortDay(language: Language, day: Weekday) {
  return date(language, Date.UTC(2026, 0, 5 + weekOrder.indexOf(day)), {
    weekday: "short",
    timeZone: "UTC",
  });
}

export type Style = "sentence" | "card";

/** Days as a sentence reads them (on weekdays) or a card (Weekdays). */
export function formatDays(
  language: Language,
  days: readonly Weekday[] | undefined,
  style: Style,
) {
  const words = automationsWords[language];
  const said = style === "card" ? words.daysCard : words.daysSaid;
  const sorted = weekOrder.filter((day) => days?.includes(day));
  if (!days || sorted.length === 7) return said.everyDay;
  if (sameDays(sorted, weekdaysOnly)) return said.weekdays;
  if (sameDays(sorted, weekendsOnly)) return said.weekends;
  if (sorted.length === 1) return said.each[sorted[0]!];
  const short = sorted.map((day) => shortDay(language, day)).join(", ");
  return style === "card" ? short : words.daysSaid.some(short);
}

/** Minutes before or after a sunrise or sunset. */
export function formatOffset(
  language: Language,
  minutes: number,
  style: Style,
) {
  const words = automationsWords[language];
  const said = style === "card" ? words.offsetCard : words.offset;
  if (minutes === 0) return said.onTheDot;
  const amount = Math.abs(minutes);
  return minutes < 0 ? said.before(amount) : said.after(amount);
}

/** How long something has lasted, as "10 minutes", or "10 min" on a card. */
export function formatMinutes(
  language: Language,
  minutes: number,
  style: Style,
) {
  const words = automationsWords[language];
  return style === "card"
    ? words.forMinutesCard(minutes)
    : words.forMinutes(minutes);
}

/**
 * A light level someone chose, in lux, as they chose it: "30 lx", "1,500
 * lx". What a sensor reads is ui-sdk's formatLightLevel.
 */
export function formatLux(language: Language, value: number) {
  return `${number(language, value, { maximumFractionDigits: 1 })} lx`;
}

/** A level in percent, as a player's volume: "30%". */
export function formatPercent(language: Language, value: number) {
  return number(language, Math.round(value), {
    style: "unit",
    unit: "percent",
  });
}

/**
 * A label that starts a sentence or a card, with a capital.
 */
export function sentenceStart(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What a field's token reads when it has nothing to show yet. */
function placeholder(language: Language, kind: FieldKind) {
  const { choose } = automationsWords[language];
  switch (kind.kind) {
    case "names":
      return choose[kind.names];
    case "place":
      return choose.room;
    case "entityOf":
      return choose.one;
    case "timeOfDay":
      return choose.time;
    case "minutes":
      return choose.howLong;
    case "lux":
      return choose.lightLevel;
    case "percent":
      return choose.level;
    case "temperature":
      return choose.temperature;
    default:
      return choose.any;
  }
}

/** What an optional field left out reads as: any device, any room. */
function anyOf(language: Language, kind: FieldKind) {
  const { any } = automationsWords[language];
  switch (kind.kind) {
    case "names":
      return any[kind.names];
    case "place":
      return any.place;
    default:
      return any.value;
  }
}

/**
 * A value as its token reads it, or undefined when there is none to show:
 * not set, or naming something the home no longer has.
 */
export function formatValue(
  language: Language,
  field: FieldSchema,
  value: unknown,
  names: Names,
  style: Style,
  context: { piece?: Pick<PieceInfo, "app" | "id">; name?: string } = {},
): string | undefined {
  const words = automationsWords[language];
  const kind = fieldKind(language, field);
  if (value === undefined && field.default !== undefined) {
    return formatValue(language, field, field.default, names, style, context);
  }
  switch (kind.kind) {
    case "names":
      if (typeof value !== "string") return undefined;
      return kind.names === "device"
        ? names.device(value)?.name
        : names[kind.names](value);
    case "place": {
      if (!isRecord(value)) return undefined;
      if (value.kind === "home") return words.wholeHome;
      if (value.kind === "room" && typeof value.id === "string") {
        return names.room(value.id);
      }
      if (value.kind === "floor" && typeof value.id === "string") {
        return names.floor(value.id);
      }
      if (value.kind === "zone" && typeof value.id === "string") {
        return names.zone(value.id);
      }
      // Chosen lights, by their devices' names, while the home has them.
      if (value.kind === "lights" && Array.isArray(value.lights)) {
        const named = value.lights.map((light: unknown) =>
          isRecord(light) && typeof light.device === "string"
            ? names.device(light.device)?.name
            : undefined,
        );
        if (
          named.length === 0 ||
          !named.every((name): name is string => Boolean(name))
        ) {
          return undefined;
        }
        return list(language, named);
      }
      return undefined;
    }
    case "entityOf":
      return typeof value === "string"
        ? names.entity(kind.type, value)
        : undefined;
    case "timeOfDay":
      return typeof value === "string" ? names.time(value) : undefined;
    case "days":
      return formatDays(language, value as Weekday[] | undefined, style);
    case "offsetMinutes":
      return formatOffset(
        language,
        typeof value === "number" ? value : 0,
        style,
      );
    case "minutes":
      return typeof value === "number"
        ? formatMinutes(language, value, style)
        : undefined;
    case "lux":
      return typeof value === "number" ? formatLux(language, value) : undefined;
    case "percent":
      return typeof value === "number"
        ? formatPercent(language, value)
        : undefined;
    case "temperature":
      return typeof value === "number" ? names.temperature(value) : undefined;
    case "choice": {
      const label = typeof value === "string" ? kind.labels[value] : undefined;
      return label && style === "card" ? sentenceStart(label) : label;
    }
    case "boolean":
      return value === true
        ? words.valueOn
        : value === false
          ? words.valueOff
          : undefined;
    default:
      break;
  }
  // A remote's press, by the words the driver's action reads as.
  if (
    context.piece?.app === null &&
    context.piece.id === "press" &&
    context.name === "action"
  ) {
    return typeof value === "string"
      ? pressLabel(value, language)
      : words.anyPress;
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  return undefined;
}

/** A sentence's text and tokens, from its {field} template. */
export function sentenceParts(
  language: Language,
  template: string,
  piece: Pick<PieceInfo, "app" | "id" | "config">,
  config: Record<string, unknown>,
  names: Names,
  style: Style = "sentence",
): Part[] {
  const fields = fieldsOf(piece.config);
  const required = requiredOf(piece.config);
  const parts: Part[] = [];
  let rest = template;
  for (const match of template.matchAll(/\{(\w+)\}/g)) {
    const [whole, name] = match;
    const at = rest.indexOf(whole);
    if (at > 0) parts.push(rest.slice(0, at));
    rest = rest.slice(at + whole.length);
    const field = fields[name!] ?? {};
    const value = config[name!] === undefined ? field.default : config[name!];
    let text = formatValue(language, field, value, names, style, {
      piece,
      name,
    });
    // Use the place's preposition and article around the saved name.
    const before = parts.at(-1);
    const place = isRecord(value) ? value.kind : undefined;
    if (
      text !== undefined &&
      field.place === true &&
      typeof before === "string" &&
      /(^|\s)[Ii]n $/.test(before) &&
      (place === "home" ||
        place === "room" ||
        place === "floor" ||
        place === "zone")
    ) {
      const words = automationsWords[language];
      const preposition = words.placePreposition[place];
      parts[parts.length - 1] = before.replace(
        /[Ii]n $/,
        (original) =>
          `${original === "In " ? sentenceStart(preposition) : preposition} `,
      );
      if (place === "home") text = words.wholeHomeAfterIn;
    }
    // An optional field left out means any; one that is set but names
    // what is gone, or a required one not set yet, is missing.
    const kind = fieldKind(language, field);
    const token: Token =
      text !== undefined
        ? { field: name!, text, missing: false }
        : config[name!] === undefined && !required.includes(name!)
          ? { field: name!, text: anyOf(language, kind), missing: false }
          : {
              field: name!,
              text: placeholder(language, kind),
              missing: true,
            };
    // Capitalize generated text at the start, keeping saved device names.
    if (
      parts.length === 0 &&
      !(field.names === "device" && text !== undefined)
    ) {
      token.text = sentenceStart(token.text);
    }
    parts.push(token);
  }
  if (rest) parts.push(rest);
  return parts;
}

/** The parts as one line of text, for labels and screen readers. */
export function plain(parts: Part[]) {
  return parts
    .map((part) => (typeof part === "string" ? part : part.text))
    .join("");
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length && a.every((each, at) => sameValue(each, b[at]))
    );
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => sameValue(a[key], b[key]))
    );
  }
  return false;
}

/** The preset a config is an instance of: the one fixing most of it. */
export function presetOf(
  piece: Pick<PieceInfo, "presets">,
  config: Record<string, unknown>,
): PiecePreset | undefined {
  return piece.presets
    .filter((preset) =>
      Object.entries(preset.config).every(([key, value]) =>
        sameValue(config[key], value),
      ),
    )
    .sort(
      (a, b) => Object.keys(b.config).length - Object.keys(a.config).length,
    )[0];
}

/**
 * How a node reads: its preset's sentence, else its piece's, else the
 * piece's title and the values that are set.
 */
export function nodeParts(
  language: Language,
  piece: PieceInfo,
  node: Pick<WorkflowNode, "config">,
  names: Names,
): Part[] {
  const template = presetOf(piece, node.config)?.sentence ?? piece.sentence;
  if (template) {
    return sentenceParts(language, template, piece, node.config, names);
  }
  const fields = fieldsOf(piece.config);
  const values = Object.entries(node.config).flatMap(([name, value]) => {
    const field = fields[name] ?? {};
    if (fieldKind(language, field).kind === "partOf") return [];
    const text = formatValue(language, field, value, names, "sentence", {
      piece,
      name,
    });
    return text === undefined ? [] : [{ field: name, text, missing: false }];
  });
  return values.length === 0
    ? [piece.title]
    : [
        `${piece.title}: `,
        ...values.flatMap((token, at) => (at === 0 ? [token] : [", ", token])),
      ];
}

/** A trigger's card in the list: a name and specifics. */
export function cardOf(
  language: Language,
  piece: PieceInfo,
  node: Pick<WorkflowNode, "config">,
  names: Names,
): { name: string; specifics: string | null } {
  const preset = presetOf(piece, node.config);
  const card = preset?.card ?? piece.card;
  if (!card) return { name: piece.title, specifics: null };
  const read = (template: string) =>
    sentenceStart(
      plain(
        sentenceParts(language, template, piece, node.config, names, "card"),
      ),
    );
  return {
    name: read(card.name),
    specifics: card.specifics ? read(card.specifics) : null,
  };
}

// The list's groups, in their order: the core's named groups first, then a
// device's by its category as the sidebar names them, then each app's by
// its name, and By hand last. A motion sensor's device trigger joins the
// core's Motion. The core names its groups by their English words, and a
// device category's group, as Buttons, by the category's English title.
const coreGroups = automationsWords.en.groups;
type CoreGroup = keyof typeof coreGroups;

/** Whether a piece is listed under By hand, so Run is what starts it. */
export const isByHand = (piece: Pick<PieceInfo, "group"> | undefined) =>
  piece?.group === coreGroups.byHand;

export type Group = { id: string; title: string };

const coreGroupId = (group: string) => `core:${group}`;

/** A group the core names, with its title in the screen's language. */
export function coreGroup(language: Language, group: string): Group {
  const id = (Object.keys(coreGroups) as CoreGroup[]).find(
    (each) => coreGroups[each] === group,
  );
  const category = deviceCategories.find(
    (each) => deviceCategoryTitle("en", each.id) === group,
  );
  const title = id
    ? automationsWords[language].groups[id]
    : category
      ? deviceCategoryTitle(language, category.id)
      : group;
  return { id: coreGroupId(group), title };
}

export function appGroup(app: string, title = app): Group {
  return { id: `app:${app}`, title };
}

/** The group a trigger's workflow is listed under, in a language. */
export function groupOf(
  language: Language,
  piece: PieceInfo,
  node: Pick<WorkflowNode, "config">,
  names: Names,
): Group {
  if (piece.group) return coreGroup(language, piece.group);
  if (piece.app) return appGroup(piece.app, names.app(piece.app));
  const kind =
    (typeof node.config.kind === "string" && node.config.kind) ||
    (typeof node.config.device === "string" &&
      names.device(node.config.device)?.kinds[0]);
  const category = kind && deviceCategoryOf(kind);
  const group =
    kind === "motion"
      ? coreGroups.motion
      : category
        ? deviceCategoryTitle("en", category.id)
        : coreGroups.devices;
  return coreGroup(language, group);
}

/** Sorts groups by type, then by their displayed names. */
export function compareGroups(language: Language) {
  const first = [coreGroups.time, coreGroups.sun, coreGroups.motion].map(
    coreGroupId,
  );
  const devices = new Set([
    coreGroupId(coreGroups.devices),
    ...deviceCategories.map(({ id }) =>
      coreGroupId(deviceCategoryTitle("en", id)),
    ),
  ]);
  const compareNames = compare(language);
  const rank = (group: string) => {
    const at = first.indexOf(group);
    if (at >= 0) return at;
    if (group === coreGroupId(coreGroups.byHand)) return first.length + 2;
    return devices.has(group) ? first.length : first.length + 1;
  };
  return (a: Group, b: Group) =>
    rank(a.id) - rank(b.id) || compareNames(a.title, b.title);
}
