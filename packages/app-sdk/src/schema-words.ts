import { z } from "zod";

import type { Language } from "./languages.js";
import { isLocalized, picked, type Localized } from "./localized.js";

// Words inside an app's JSON Schemas: a field's title, which a workflow
// editor's form names it by, and a choice's labels (choice()), in each
// language the app has them in. A manifest keeps every language; whoever
// reads a schema gets one: Ajv and AI agents English, a client its own.

/**
 * A config field's title for .meta(), with translations beside its JSON
 * Schema title.
 */
export function fieldTitle(title: Localized): z.GlobalMeta {
  return typeof title === "string"
    ? { title }
    : { title: title.en, titleTranslations: title };
}

// The keywords whose value is a schema, a list of schemas or a map of them,
// so a property called title is never taken for a title.
const oneSchema = [
  "items",
  "additionalProperties",
  "not",
  "if",
  "then",
  "else",
  "contains",
  "propertyNames",
  "unevaluatedProperties",
  "unevaluatedItems",
  "additionalItems",
  "contentSchema",
] as const;
const listOfSchemas = ["prefixItems", "allOf", "anyOf", "oneOf"] as const;
const mapOfSchemas = [
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Visit = (schema: Record<string, unknown>, path: string) => void;

// Visit just the schema keywords, leaving values such as defaults alone.
function walkSchemas(
  schema: unknown,
  visit: Visit,
  copy: boolean,
  path = "",
): unknown {
  if (!isRecord(schema)) return schema;
  const node = copy ? { ...schema } : schema;
  visit(node, path);
  const walk = (child: unknown, at: string) =>
    walkSchemas(child, visit, copy, `${path}/${at}`);
  const walkList = (children: unknown[], key: string) =>
    children.map((child, index) => walk(child, `${key}/${index}`));
  for (const key of oneSchema) {
    const child = node[key];
    if (child === undefined) continue;
    const next = walk(child, key);
    if (copy) node[key] = next;
  }
  for (const key of listOfSchemas) {
    const list = node[key];
    if (Array.isArray(list)) {
      const children = walkList(list, key);
      if (copy) node[key] = children;
    }
  }
  for (const key of mapOfSchemas) {
    const map = node[key];
    if (isRecord(map)) {
      const children = Object.entries(map).map(
        ([name, each]) => [name, walk(each, `${key}/${name}`)] as const,
      );
      if (copy) node[key] = Object.fromEntries(children);
    }
  }
  return node;
}

// Words of any length: a schema's own checks judge its text, not this.
const isWords = (value: unknown) => isLocalized(value, () => true);
type PickedText<Text> = Text extends Localized ? string : Text;
type PickedLabels<Labels> = {
  [Value in keyof Labels]: PickedText<Labels[Value]>;
};
type PickedChildren<Children> = {
  [Key in keyof Children]: PickedSchema<Children[Key]>;
};
type PickedSchema<Schema> = Schema extends object
  ? {
      [
        Key in keyof Schema as Key extends "titleTranslations" ? never : Key
      ]: Key extends "title"
        ? PickedText<Schema[Key]>
        : Key extends "labels"
          ? PickedLabels<Schema[Key]>
          : Key extends (typeof oneSchema)[number]
            ? PickedSchema<Schema[Key]>
            : Key extends (typeof listOfSchemas | typeof mapOfSchemas)[number]
              ? PickedChildren<Schema[Key]>
              : Schema[Key];
    }
  : Schema;

/** A JSON Schema with its titles and choices' labels in one language. */
export function pickSchemaWords<Schema>(
  schema: Schema,
  language: Language,
): PickedSchema<Schema> {
  const pick = (words: unknown) =>
    isWords(words) ? picked(words, language) : words;
  return walkSchemas(
    schema,
    (node) => {
      if ("title" in node) {
        node.title = pick(
          isWords(node.titleTranslations) ? node.titleTranslations : node.title,
        );
      }
      delete node.titleTranslations;
      if (isRecord(node.labels)) {
        node.labels = Object.fromEntries(
          Object.entries(node.labels).map(([value, label]) => [
            value,
            pick(label),
          ]),
        );
      }
    },
    true,
  ) as PickedSchema<Schema>;
}

/**
 * Where a JSON Schema's words are not words: a title, or a choice's label,
 * without English or in a language Sanctum doesn't know.
 */
export function schemaWordsProblems(schema: unknown): string[] {
  const problems: string[] = [];
  walkSchemas(
    schema,
    (each, path) => {
      if ("title" in each && !isWords(each.title)) {
        problems.push(`${path || "/"}: its title needs words in English`);
      }
      if (
        "titleTranslations" in each &&
        (typeof each.title !== "string" || !isWords(each.titleTranslations))
      ) {
        problems.push(
          `${path || "/"}: its title translations need words in English`,
        );
      }
      if ("labels" in each) {
        const labels = each.labels;
        if (!isRecord(labels) || !Object.values(labels).every(isWords)) {
          problems.push(`${path || "/"}: each choice's label needs English`);
        }
      }
    },
    false,
  );
  return problems;
}
