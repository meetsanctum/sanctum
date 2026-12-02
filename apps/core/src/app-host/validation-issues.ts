import type { ConfigProblemDetails } from "@meetsanctum/app-sdk";
import type { ErrorObject } from "ajv";
import type { z } from "zod";

// Why a value did not pass: where, in English words for the log, and as a
// code with its details, which clients word (WorkflowProblem). `rule` is the
// code a rule of the core's own carries in its params.
export type Issue = {
  path: (string | number)[];
  message: string;
  rule?: string;
} & ConfigProblemDetails;

const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

function ajvIssue(
  keyword: string,
  params: Record<string, unknown>,
): ConfigProblemDetails {
  const limit = finite(params.limit);
  switch (keyword) {
    case "required":
      return { issue: "required" };
    case "type":
      return {
        issue: "type",
        ...(typeof params.type === "string" && { expected: params.type }),
      };
    case "minimum":
      return { issue: "too_small", limit };
    case "exclusiveMinimum":
      return { issue: "too_small", limit, exclusive: true };
    case "minLength":
      return { issue: "too_small", limit, unit: "characters" };
    case "minItems":
      return { issue: "too_small", limit, unit: "items" };
    case "minProperties":
      return { issue: "too_small", limit, unit: "fields" };
    case "maximum":
      return { issue: "too_big", limit };
    case "exclusiveMaximum":
      return { issue: "too_big", limit, exclusive: true };
    case "maxLength":
      return { issue: "too_big", limit, unit: "characters" };
    case "maxItems":
      return { issue: "too_big", limit, unit: "items" };
    case "maxProperties":
      return { issue: "too_big", limit, unit: "fields" };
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

function zodBound(each: z.core.$ZodIssueTooSmall | z.core.$ZodIssueTooBig) {
  const limit = each.code === "too_small" ? each.minimum : each.maximum;
  const unit =
    each.origin === "string"
      ? "characters"
      : each.origin === "array" || each.origin === "set"
        ? "items"
        : undefined;
  return {
    issue: each.code,
    limit: finite(Number(limit)),
    ...(unit !== undefined && { unit }),
    ...(each.inclusive === false && { exclusive: true }),
  } satisfies ConfigProblemDetails;
}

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
        return valueAt(value, path) === undefined
          ? { ...base, issue: "required" }
          : { ...base, issue: "type", expected: each.expected };
      case "too_small":
      case "too_big":
        return { ...base, ...zodBound(each) };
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

export function ajvIssues(errors: readonly ErrorObject[]): Issue[] {
  const byPath = new Map<string, Issue>();
  const unexpected = new Set<string>();
  for (const { instancePath, keyword, params, message } of errors) {
    const extra =
      keyword === "additionalProperties" || keyword === "unevaluatedProperties";
    // One extra field marks the object, even if many more are present.
    if (extra && unexpected.has(instancePath)) continue;
    if (extra) unexpected.add(instancePath);
    const property =
      keyword === "required"
        ? [String(params.missingProperty)]
        : keyword === "additionalProperties"
          ? [String(params.additionalProperty)]
          : keyword === "unevaluatedProperties"
            ? [String(params.unevaluatedProperty)]
            : [];
    const path = [
      ...instancePath
        .split("/")
        .slice(1)
        .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
        .map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
      ...property,
    ];
    // A union's options each say why they refuse: the first says enough.
    const key = JSON.stringify(path);
    if (!byPath.has(key)) {
      byPath.set(key, {
        path,
        message: message ?? "It does not fit",
        ...ajvIssue(keyword, params),
      });
    }
  }
  return [...byPath.values()];
}

/** Why a value did not pass, as one line for the log. */
export function issuesText(issues: readonly Issue[]) {
  return issues
    .map(({ path, message }) =>
      path.length > 0 ? `${path.join(".")}: ${message}` : message,
    )
    .join("; ");
}
