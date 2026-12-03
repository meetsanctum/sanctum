import {
  permissionWords,
  type ConfigProblemDetails,
  type Language,
  type WorkflowProblem,
} from "@meetsanctum/app-sdk";
import { number } from "@meetsanctum/app-sdk/words";

import type { Names } from "./sentences";
import { automationsWords } from "./words";

// What the core's codes for a workflow's problems say: one line each, under
// the card it is about or on the automation's page, without a full stop, as
// the core sends no words of its own for them. A value it names is called by
// its name where the home still has it.

type ProblemWords = (typeof automationsWords)["en"]["problem"];

function limitWords(
  language: Language,
  words: ProblemWords,
  limit: number,
  unit: ConfigProblemDetails["unit"],
) {
  switch (unit) {
    case "characters":
      return words.characters(limit);
    case "items":
      return words.items(limit);
    case "fields":
      return words.fields(limit);
    default:
      return number(language, limit, {
        maximumSignificantDigits: 17,
        notation:
          limit !== 0 && Math.abs(limit) < 1e-6 ? "scientific" : "standard",
      });
  }
}

function configWords(
  language: Language,
  { issue, limit, unit, exclusive, expected }: ConfigProblemDetails,
  fallback: string,
): string {
  const words = automationsWords[language].problem;
  switch (issue) {
    case "required":
      return words.needsValue;
    case "too_small": {
      if (limit === undefined) return words.tooSmall;
      const count = limitWords(language, words, limit, unit);
      return exclusive ? words.moreThan(count) : words.orMore(count);
    }
    case "too_big": {
      if (limit === undefined) return words.tooLarge;
      const count = limitWords(language, words, limit, unit);
      return exclusive ? words.lessThan(count) : words.orLess(count);
    }
    case "choice":
      return words.chooseOption;
    case "format":
      return words.format;
    case "type":
      switch (expected) {
        case "number":
          return words.useNumber;
        case "int":
        case "integer":
          return words.useWholeNumber;
        case "string":
          return words.useText;
        case "boolean":
          return words.chooseTrueOrFalse;
        default:
          return words.wrongType;
      }
    case "unknown_field":
      return words.unknownField;
    default:
      return fallback;
  }
}

/** Why an automation can't run, as one line. */
export function problemText(
  language: Language,
  problem: WorkflowProblem,
  names: Pick<Names, "device" | "app">,
): string {
  const words = automationsWords[language].problem;
  const app = (id: string) => names.app(id) ?? id;
  const device = (id: string) => names.device(id)?.name;
  switch (problem.code) {
    case "duplicate_node":
      return words.sharedId;
    case "edge_to_nothing":
      return words.leadsToNothing;
    case "app_missing":
      return words.appMissing;
    case "piece_missing":
      return problem.app === null
        ? words.cardGone
        : words.appCardGone(app(problem.app));
    case "config":
      return configWords(language, problem, words.doesntFit);
    case "schema_failed":
      return words.unchecked;
    case "named_missing":
      return words.namedMissing[problem.kind];
    case "named_removed":
      return words.namedRemoved[problem.kind];
    case "capability_missing":
    case "capability_not_on_device":
      return words.lacksThis;
    case "command_unfit":
      return configWords(language, problem, words.cantTakeThis);
    case "device_cannot": {
      const name = device(problem.device);
      return name ? words.deviceCantDoThis(name) : words.cantDoThis;
    }
    case "button_missing":
      return problem.capability === undefined
        ? words.noButtons
        : words.noSuchButton;
    case "button_action_missing": {
      const name = device(problem.device);
      return name ? words.deviceNoSuchPress(name) : words.noSuchPress;
    }
    case "entity_type_missing":
      return words.noAppBrings;
    case "no_trigger":
      return words.needsWhen;
    case "no_step":
      return words.needsThen;
    case "no_path":
      return words.noPath;
    case "hold_needs_state":
      return words.holdNeedsState;
    case "times_must_differ":
      return words.timesMustDiffer;
    case "entity_or_type":
    case "app_and_key":
      return words.chooseWhat;
    case "not_held":
      return words.notHeld(
        app(problem.app),
        permissionWords(language, problem.permission).title,
      );
    case "must_name_capability":
      return words.mustNamePart(app(problem.app));
    case "must_name_device":
      return words.mustNameDevice(app(problem.app));
    case "entity_not_own":
      return words.ownItemsOnly(app(problem.app));
    case "app_not_running":
      return words.notRunning(app(problem.app));
    case "app_paused":
      return words.paused(app(problem.app));
  }
}
