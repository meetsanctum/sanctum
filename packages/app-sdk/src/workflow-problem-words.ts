import { permissionWords } from "./permission-words.js";
import { number, plural } from "./words.js";
import type {
  ConfigProblemDetails,
  NamedThing,
  WorkflowProblemInfo,
} from "./workflows.js";

// What the core's codes for a workflow's problems say: one line each, under
// the card it is about or on the automation's page, without a full stop.
// A value it names is called by its name where the home still has it.

const things: Record<NamedThing, string> = {
  room: "room",
  floor: "floor",
  zone: "zone",
  device: "device",
  entity: "item",
};

function limitWords(limit: number, unit: ConfigProblemDetails["unit"]) {
  switch (unit) {
    case "characters":
      return plural("en", limit, { one: "# character", other: "# characters" });
    case "items":
      return plural("en", limit, { one: "# item", other: "# items" });
    case "fields":
      return plural("en", limit, { one: "# field", other: "# fields" });
    default:
      return number("en", limit, {
        maximumSignificantDigits: 17,
        notation:
          limit !== 0 && Math.abs(limit) < 1e-6 ? "scientific" : "standard",
      });
  }
}

function configWords(
  { issue, limit, unit, exclusive, expected }: ConfigProblemDetails,
  fallback: string,
): string {
  switch (issue) {
    case "required":
      return "This needs a value";
    case "too_small": {
      if (limit === undefined) return "This value is too small";
      const count = limitWords(limit, unit);
      return exclusive ? `Use more than ${count}` : `Use ${count} or more`;
    }
    case "too_big": {
      if (limit === undefined) return "This value is too large";
      const count = limitWords(limit, unit);
      return exclusive ? `Use less than ${count}` : `Use ${count} or less`;
    }
    case "choice":
      return "Choose one of its options";
    case "format":
      return "This value isn't written the way it takes";
    case "type":
      switch (expected) {
        case "number":
          return "Use a number";
        case "int":
        case "integer":
          return "Use a whole number";
        case "string":
          return "Use text";
        case "boolean":
          return "Choose true or false";
        default:
          return "This value is the wrong type";
      }
    case "unknown_field":
      return "This field isn't accepted";
    default:
      return fallback;
  }
}

/** Why an automation can't run, as one line. */
export function workflowProblemText(
  problem: WorkflowProblemInfo,
  names?: {
    device?(id: string): { name: string } | undefined;
    app?(id: string): string | undefined;
  },
): string {
  const app = (id: string) => names?.app?.(id) ?? id;
  const device = (id: string) => names?.device?.(id)?.name;
  switch (problem.code) {
    case "duplicate_node":
      return "Two cards share an id";
    case "edge_to_nothing":
      return "A card leads to one that isn't there";
    case "app_missing":
      return "The app this comes from isn't installed";
    case "piece_missing":
      return problem.app === null
        ? "This card is no longer there"
        : `${app(problem.app)} no longer has this card`;
    case "config":
      return configWords(problem, "This value doesn't fit");
    case "schema_failed":
      return "Its settings couldn't be checked";
    case "named_missing":
      return problem.kind === "entity"
        ? "What it names isn't there"
        : `The ${things[problem.kind]} it names isn't there`;
    case "named_removed":
      return problem.kind === "entity"
        ? "What it names was removed"
        : `The ${things[problem.kind]} it names was removed`;
    case "capability_missing":
    case "capability_not_on_device":
      return "The device it names doesn't have this";
    case "command_unfit":
      return configWords(problem, "The device it names can't take this");
    case "device_cannot": {
      const name = device(problem.device);
      return name
        ? `${name} can't do this`
        : "The device it names can't do this";
    }
    case "button_missing":
      return problem.capability === undefined
        ? "The device it names has no buttons"
        : "The device it names has no such button";
    case "button_action_missing": {
      const name = device(problem.device);
      return name
        ? `${name} doesn't have this press`
        : "The device it names doesn't have this press";
    }
    case "entity_type_missing":
      return "No app brings what it names";
    case "no_trigger":
      return "It needs a card under When";
    case "no_step":
      return "It needs a card under Then";
    case "no_path":
      return "No card under When leads to one under Then";
    case "hold_needs_state":
      return "Choose what changes before how long it holds";
    case "times_must_differ":
      return "The two times must differ";
    case "entity_or_type":
    case "app_and_key":
      return "Choose what it's about";
    case "not_held":
      return `${app(problem.app)} doesn't have “${permissionWords(problem.permission).title}”`;
    case "must_name_capability":
      return `${app(problem.app)} needs to name a device's part here`;
    case "must_name_device":
      return `${app(problem.app)} needs to name a device here`;
    case "entity_not_own":
      return `${app(problem.app)} can only use its own items here`;
    case "app_not_running":
      return `${app(problem.app)} isn't running`;
    case "app_paused":
      return `${app(problem.app)} is paused`;
    default:
      return problem.message ?? "This automation has a problem";
  }
}
