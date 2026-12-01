import { z } from "zod";

import type { Language } from "./languages.js";
import { isLocalized, picked, type Localized } from "./localized.js";

// Words inside an app's JSON Schemas: a field's title, which a workflow
// editor's form names it by, and a choice's labels (choice()), in each
// language the app has them in. A manifest keeps every language; whoever
// reads a schema gets one: Ajv and AI agents English, a client its own.

/**
 * A config field's title for .meta(), in each language the app has it in:
 * zod types a schema's title as one string.
 */
export function fieldTitle(title: Localized): z.GlobalMeta {
  return { title } as z.GlobalMeta;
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
];
const listOfSchemas = ["prefixItems", "allOf", "anyOf", "oneOf"];
const mapOfSchemas = [
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Visit = (schema: Record<string, unknown>, path: string) => void;

// Each schema inside a schema, itself first, with where it is.
function eachSchema(schema: unknown, visit: Visit, path = "") {
  if (!isRecord(schema)) return;
  visit(schema, path);
  for (const key of oneSchema) {
    eachSchema(schema[key], visit, `${path}/${key}`);
  }
  for (const key of listOfSchemas) {
    const list = schema[key];
    if (Array.isArray(list)) {
      list.forEach((each, index) =>
        eachSchema(each, visit, `${path}/${key}/${index}`),
      );
    }
  }
  for (const key of mapOfSchemas) {
    const map = schema[key];
    if (isRecord(map)) {
      for (const [name, each] of Object.entries(map)) {
        eachSchema(each, visit, `${path}/${key}/${name}`);
      }
    }
  }
}

// A copy of a schema with its words changed, everything else as it was.
function mapSchema(
  schema: unknown,
  change: (words: unknown) => unknown,
): unknown {
  if (!isRecord(schema)) return schema;
  const copy: Record<string, unknown> = { ...schema };
  if ("title" in copy) copy.title = change(copy.title);
  if (isRecord(copy.labels)) {
    copy.labels = Object.fromEntries(
      Object.entries(copy.labels).map(([value, label]) => [
        value,
        change(label),
      ]),
    );
  }
  for (const key of oneSchema) {
    if (key in copy) copy[key] = mapSchema(copy[key], change);
  }
  for (const key of listOfSchemas) {
    const list = copy[key];
    if (Array.isArray(list)) {
      copy[key] = list.map((each) => mapSchema(each, change));
    }
  }
  for (const key of mapOfSchemas) {
    const map = copy[key];
    if (isRecord(map)) {
      copy[key] = Object.fromEntries(
        Object.entries(map).map(([name, each]) => [
          name,
          mapSchema(each, change),
        ]),
      );
    }
  }
  return copy;
}

// Words of any length: a schema's own checks judge its text, not this.
const isWords = (value: unknown) => isLocalized(value, () => true);

/** A JSON Schema with its titles and choices' labels in one language. */
export function pickSchemaWords<Schema>(
  schema: Schema,
  language: Language,
): Schema {
  return mapSchema(schema, (words) =>
    isWords(words) ? picked(words as Localized, language) : words,
  ) as Schema;
}

/**
 * Where a JSON Schema's words are not words: a title, or a choice's label,
 * without English or in a language Sanctum doesn't know.
 */
export function schemaWordsProblems(schema: unknown): string[] {
  const problems: string[] = [];
  eachSchema(schema, (each, path) => {
    if ("title" in each && !isWords(each.title)) {
      problems.push(`${path || "/"}: its title needs words in English`);
    }
    if ("labels" in each) {
      const labels = each.labels;
      if (!isRecord(labels) || !Object.values(labels).every(isWords)) {
        problems.push(`${path || "/"}: each choice's label needs English`);
      }
    }
  });
  return problems;
}
