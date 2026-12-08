import {
  deviceCategoryOf,
  lightColours,
  requestStepLimits,
  type AiToolAnswer,
  type DeviceCategory,
  type Language,
  type ModelTool,
  type RequestStep,
  type RequestStepDevice,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";

import { de } from "./step-words.de.js";
import { en } from "./step-words.en.js";
import { isRecoverableRefusal, type Overview } from "./tools.js";

// What the Assistant does for a request, step by step, for a screen to list
// above its reply: each tool call that changed something or looked at it,
// worded in the request's language, and each time the model worked out what
// to do, as "thinking" with its seconds. Its thoughts are never kept: the
// model's answers stream past without a word of them taken.
//
// Looking around isn't a step: the home's overview never is, and what was
// read is listed only while nothing was changed, so "Checked Back Door"
// shows where looking was all it did. A call the model got wrong, which it
// puts right in its next answer, isn't one either.

const stepWords = { en, de } as const;
type StepWords = (typeof stepWords)[Language];

type Action = Extract<RequestStep, { kind: "action" }>;

// What the lights tool says of each light: done, or left as it was because
// that was what was asked, or all the room's rule or the light allows.
const lightsDone = new Set(["sent", "confirmed"]);
const lightsLeft = new Set(["off", "already", "kept_off", "unsupported"]);

// The core's own tools; any other is an app's, named for it.
const coreTools = new Set([
  "home_overview",
  "lights",
  "device_command",
  "entities",
  "run",
  "announce",
  "history",
  "activity",
]);

type LightState = {
  on?: unknown;
  brightness?: unknown;
  colorTemperature?: unknown;
  colorMode?: unknown;
  hue?: unknown;
  saturation?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parsed(answer: AiToolAnswer): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(answer.text) as unknown;
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// Warm white from 3,000 K, cool white from 5,000 K, in mireds.
const warmFrom = 333;
const coolTo = 200;

function lightLook(state: LightState, words: StepWords): string | undefined {
  if (
    !(
      state.colorMode === "temperature" &&
      typeof state.colorTemperature === "number"
    ) &&
    typeof state.hue === "number" &&
    typeof state.saturation === "number"
  ) {
    if (state.saturation >= 20) {
      const hue = ((state.hue % 360) + 360) % 360;
      const nearest = lightColours.reduce((best, colour) => {
        const away = (each: number) =>
          Math.min(Math.abs(each - hue), 360 - Math.abs(each - hue));
        return away(colour.hue) < away(best.hue) ? colour : best;
      });
      return words.colours[nearest.name];
    }
    return words.whites.neutral;
  }
  if (typeof state.colorTemperature === "number") {
    return state.colorTemperature >= warmFrom
      ? words.whites.warm
      : state.colorTemperature <= coolTo
        ? words.whites.cool
        : words.whites.neutral;
  }
  return undefined;
}

/** A device's state before and after in words, each saying only what differs. */
function lightChange(
  before: unknown,
  after: unknown,
  words: StepWords,
  number: Intl.NumberFormat,
): Pick<RequestStepDevice, "before" | "after"> | undefined {
  if (!isRecord(after) || typeof after.on !== "boolean") return undefined;
  const now = after as LightState;
  const was = isRecord(before) ? (before as LightState) : undefined;
  type Parts = { on: false } | { on: true; brightness?: string; look?: string };
  const parts = (state: LightState): Parts => {
    if (state.on !== true) return { on: false };
    const brightness =
      typeof state.brightness === "number"
        ? number.format(Math.round(state.brightness))
        : undefined;
    return { on: true, brightness, look: lightLook(state, words) };
  };
  const afterParts = parts(now);
  const afterText = !afterParts.on
    ? words.off
    : [
        afterParts.brightness === undefined
          ? words.on
          : words.percent(afterParts.brightness),
        afterParts.look,
      ]
        .filter(Boolean)
        .join(", ");
  if (!was || typeof was.on !== "boolean") return { after: afterText };
  const beforeParts = parts(was);
  let beforeText: string;
  if (!beforeParts.on) beforeText = words.off;
  else if (!afterParts.on) beforeText = words.on;
  else {
    // "80 → 30 percent, warm white": the unit and a look that stays are
    // said once, after.
    const level =
      beforeParts.brightness === undefined
        ? words.on
        : afterParts.brightness === undefined
          ? words.percent(beforeParts.brightness)
          : beforeParts.brightness;
    beforeText = [
      level,
      beforeParts.look !== afterParts.look ? beforeParts.look : undefined,
    ]
      .filter(Boolean)
      .join(", ");
  }
  return beforeText === afterText
    ? { after: afterText }
    : { before: beforeText, after: afterText };
}

/** A thermostat's targets in the home's unit: "21 °C", "68–75 °F". */
function thermostatTargets(
  state: Record<string, unknown>,
  degrees: Degrees,
): string | undefined {
  const heat = state.mode === "cool" ? undefined : state.heatTarget;
  const cool = state.mode === "heat" ? undefined : state.coolTarget;
  const symbol = degreeSymbols[degrees.unit];
  if (typeof heat === "number" && typeof cool === "number") {
    return `${degrees(heat)}–${degrees(cool)} ${symbol}`;
  }
  const target = typeof heat === "number" ? heat : cool;
  return typeof target === "number"
    ? `${degrees(target)} ${symbol}`
    : undefined;
}

/** Degrees Celsius as a number in the home's unit, which it names. */
type Degrees = ((celsius: number) => string) & { unit: TemperatureUnit };

// The same in every language the Assistant speaks.
const degreeSymbols = { celsius: "°C", fahrenheit: "°F" } as const;

/** Another kind of device's state in words, where it has a simple one. */
function stateWords(
  kind: string,
  state: unknown,
  words: StepWords,
  degrees: Degrees,
): string | undefined {
  if (!isRecord(state)) return undefined;
  if (kind === "thermostat") {
    if (state.mode === "off") return words.off;
    return thermostatTargets(state, degrees);
  }
  if (typeof state.on === "boolean") return state.on ? words.on : words.off;
  return undefined;
}

function deviceIn(overview: Overview | undefined, id: unknown) {
  return typeof id === "string"
    ? overview?.devices.find((device) => device.id === id)
    : undefined;
}

const categoryIcon = (category: DeviceCategory | undefined) =>
  category ? ({ kind: "category", category } as const) : undefined;

// An app's tool is named for it: sanctum_moods_runMood, or
// sanctum_moods__other_action for an action outside its own namespace.
function appOfTool(name: string): string | undefined {
  if (coreTools.has(name)) return undefined;
  const [app] = name.split("__");
  const parts = (app ?? "").split("_");
  if (!name.includes("__")) parts.pop();
  return parts.length >= 2 ? parts.join(".") : undefined;
}

/** The steps of one request, as its tools and model calls go. */
export function createSteps(options: {
  language: Language;
  /** Each change to the list, the whole list. */
  onChange: (steps: RequestStep[]) => void;
  now?: () => number;
}) {
  const words = stepWords[options.language];
  const number = new Intl.NumberFormat(options.language, {
    maximumFractionDigits: 1,
  });
  const names = new Intl.ListFormat(options.language, { type: "conjunction" });
  const now = options.now ?? Date.now;
  type Entry =
    | { kind: "thinking"; id: number; startedAt: number; seconds?: number }
    | {
        kind: "action";
        step: Action;
        // The call's input, which its words come from.
        input: Record<string, unknown>;
        // A mistake the model puts right, which isn't listed.
        dropped?: boolean;
      };
  const entries: Entry[] = [];
  let overview: Overview | undefined;
  // Degrees in the home's unit, as the overview says it.
  const degrees = (): Degrees => {
    const unit: TemperatureUnit =
      overview?.home?.temperatureUnit === "fahrenheit"
        ? "fahrenheit"
        : "celsius";
    return Object.assign(
      (celsius: number) =>
        number.format(unit === "fahrenheit" ? (celsius * 9) / 5 + 32 : celsius),
      { unit },
    );
  };
  // What the entities tool named, for `run` and for apps' names.
  const entities = new Map<string, { name: string; type: string }>();
  const appNames = new Map<string, string>();
  const readOnly = new Set<string>();

  function list(): RequestStep[] {
    const actions = entries.flatMap((entry) =>
      entry.kind === "action" && !entry.dropped ? [entry.step] : [],
    );
    const changed = actions.some((step) => step.does === "change");
    let steps = entries.flatMap((entry): RequestStep[] => {
      if (entry.kind === "thinking") {
        return [
          entry.seconds === undefined
            ? { kind: "thinking", id: entry.id, state: "running" }
            : {
                kind: "thinking",
                id: entry.id,
                state: "done",
                seconds: entry.seconds,
              },
        ];
      }
      if (entry.dropped) return [];
      // What it read before a change was looking around.
      if (changed && entry.step.does === "check") return [];
      // A copy, as the step goes on changing.
      return [{ ...entry.step }];
    });
    let excess = steps.length - requestStepLimits.steps;
    if (excess <= 0) return steps;
    // Keep failures and work under way, removing the oldest completed
    // thinking first, then the oldest completed actions.
    for (const kind of ["thinking", "action"] as const) {
      steps = steps.filter((step) => {
        if (excess > 0 && step.kind === kind && step.state === "done") {
          excess--;
          return false;
        }
        return true;
      });
    }
    // If failures and work under way alone fill the limit, keep the latest.
    return steps.slice(-requestStepLimits.steps);
  }

  const changes = () => options.onChange(list());

  function lightsSubject(input: Record<string, unknown>): string {
    const place = isRecord(input.place) ? input.place : {};
    const named = <T extends { id: string; name: string }>(
      among: readonly T[] | undefined,
    ) => among?.find((each) => each.id === place.id)?.name;
    if (place.kind === "room") {
      const room = named(overview?.rooms);
      if (room) return words.lights.room(room);
    }
    if (place.kind === "floor") {
      const floor = named(overview?.floors);
      if (floor) return words.lights.floor(floor);
    }
    if (place.kind === "home") return words.lights.home;
    if (Array.isArray(place.lights)) {
      const devices = [
        ...new Set(
          place.lights.flatMap((light: unknown) => {
            const device = isRecord(light)
              ? deviceIn(overview, light.device)
              : undefined;
            return device ? [device.name] : [];
          }),
        ),
      ];
      if (devices.length > 0 && devices.length <= 3) {
        return names.format(devices);
      }
      return words.lights.some(place.lights.length);
    }
    return words.lights.some(0);
  }

  function lightsSentence(
    input: Record<string, unknown>,
    say: (what: string) => string,
  ): string {
    const text = say(lightsSubject(input));
    if (text.length <= requestStepLimits.text) return text;
    const place = isRecord(input.place) ? input.place : {};
    return say(
      words.lights.some(Array.isArray(place.lights) ? place.lights.length : 0),
    );
  }

  function lightsText(input: Record<string, unknown>): string {
    return lightsSentence(input, (what) => {
      switch (input.to) {
        case "on":
          return words.turnedOn(what);
        case "off":
          return words.turnedOff(what);
        case "brighter":
          return words.brightened(what);
        case "dimmer":
          return words.dimmed(what);
      }
      const set = isRecord(input.set) ? (input.set as LightState) : {};
      const look = lightLook(set, words);
      const brightness =
        typeof set.brightness === "number"
          ? words.percent(number.format(set.brightness))
          : undefined;
      const to = [look, brightness].filter(Boolean).join(", ");
      return to ? words.setTo(what, to) : words.changed(what);
    });
  }

  // The lights' answer, light by light: those it changed with their states
  // before and after, and those that didn't do what was asked.
  function lightsAnswered(
    step: Action,
    input: Record<string, unknown>,
    answer: AiToolAnswer,
  ) {
    const value = parsed(answer);
    const lights = Array.isArray(value?.lights) ? value.lights : undefined;
    if (!lights) {
      step.state = "failed";
      return;
    }
    const devices: RequestStepDevice[] = [];
    for (const light of lights) {
      if (!isRecord(light) || typeof light.name !== "string") continue;
      const result = String(light.result);
      if (lightsDone.has(result)) {
        const change = lightChange(light.before, light.state, words, number);
        devices.push({ name: light.name, ...(change ?? { after: words.on }) });
      } else if (!(result === "skipped" && lightsLeft.has(String(light.why)))) {
        devices.push({
          name: light.name,
          after: result === "offline" ? words.didntAnswer : words.notChanged,
          failed: true,
        });
      }
    }
    const failed = answer.isError || devices.some((device) => device.failed);
    if (devices.length === 0 && !failed) {
      // Already as asked: it looked, and there was nothing to change.
      step.does = "check";
      step.text = lightsSentence(input, words.checked);
    }
    step.state = failed ? "failed" : "done";
    if (devices.length > 0) {
      step.devices = devices.slice(0, requestStepLimits.devices);
    }
  }

  // Each step as its call starts: what it's about.
  function started(
    name: string,
    input: Record<string, unknown>,
  ): Action | undefined {
    const base = { kind: "action", state: "running" } as const;
    switch (name) {
      case "lights":
        return {
          ...base,
          does: "change",
          text: lightsText(input),
          icon: { kind: "category", category: "lights" },
        };
      case "device_command": {
        const device = deviceIn(overview, input.device);
        if (!device) return undefined;
        const capability = device.capabilities.find(
          (each) => each.id === input.capability,
        );
        const command = isRecord(input.command) ? input.command : {};
        const isThermostat = capability?.kind === "thermostat";
        const target = isThermostat
          ? thermostatTargets(command, degrees())
          : undefined;
        // A thermostat's mode alone: "Turned off …", "Set … to cool".
        const mode =
          isThermostat && target === undefined ? command.mode : undefined;
        const text =
          typeof command.on === "boolean"
            ? command.on
              ? words.turnedOn(device.name)
              : words.turnedOff(device.name)
            : target !== undefined
              ? words.setTo(device.name, target)
              : mode === "off"
                ? words.turnedOff(device.name)
                : mode === "heat" || mode === "cool" || mode === "auto"
                  ? words.setTo(device.name, words.modes[mode])
                  : words.changed(device.name);
        const icon = categoryIcon(
          capability ? deviceCategoryOf(capability.kind)?.id : undefined,
        );
        return { ...base, does: "change", text, ...(icon ? { icon } : {}) };
      }
      case "run": {
        const app = typeof input.app === "string" ? input.app : undefined;
        const seen = entities.get(`${app} ${String(input.key)}`);
        const text = !seen
          ? words.ranInApp
          : seen.type === "mood"
            ? words.startedMood(seen.name)
            : words.ran(seen.name);
        return {
          ...base,
          does: "change",
          text,
          ...(app ? { icon: { kind: "app", app } } : {}),
        };
      }
      case "announce":
        return {
          ...base,
          does: "change",
          text: words.announced,
          icon: { kind: "category", category: "media" },
        };
      case "history":
      case "activity": {
        const device = deviceIn(overview, input.device);
        const capability =
          device?.capabilities.find((each) => each.id === input.capability) ??
          device?.capabilities[0];
        const icon = categoryIcon(
          capability ? deviceCategoryOf(capability.kind)?.id : undefined,
        );
        const text = device
          ? name === "history"
            ? words.history(device.name)
            : words.activity(device.name)
          : words.homeActivity;
        if (name === "history" && !device) return undefined;
        return { ...base, does: "check", text, ...(icon ? { icon } : {}) };
      }
      // The Assistant's own look at what apps bring, for a mood's name,
      // is looking around: only the model's is listed.
      case "entities":
        return entries.some((entry) => entry.kind === "thinking")
          ? { ...base, does: "check", text: words.checkedApps }
          : undefined;
      default: {
        const app = appOfTool(name);
        if (!app) return undefined;
        const appName = appNames.get(app);
        return {
          ...base,
          does: readOnly.has(name) ? "check" : "change",
          text: appName ? words.checkedApp(appName) : words.usedApp,
          icon: { kind: "app", app },
        };
      }
    }
  }

  // What the home's overview and the entities tool name, which later
  // steps' words use.
  function learn(name: string, answer: AiToolAnswer) {
    if (name === "home_overview") {
      overview = parsed(answer) as Overview | undefined;
      return;
    }
    const listed = name === "entities" ? parsed(answer)?.entities : undefined;
    if (!Array.isArray(listed)) return;
    for (const entity of listed) {
      if (!isRecord(entity)) continue;
      const { app, key, name: entityName, type, appName } = entity;
      if (typeof app !== "string") continue;
      if (typeof appName === "string") appNames.set(app, appName);
      if (typeof entityName === "string" && typeof type === "string") {
        entities.set(`${app} ${String(key)}`, { name: entityName, type });
      }
    }
  }

  function finished(
    name: string,
    step: Action,
    input: Record<string, unknown>,
    answer: AiToolAnswer,
  ) {
    if (name === "lights") return lightsAnswered(step, input, answer);
    if (answer.isError) {
      step.state = "failed";
      return;
    }
    const value = parsed(answer);
    if (name === "entities" && value && Array.isArray(value.entities)) {
      const apps = new Set(
        value.entities.flatMap((entity: unknown) =>
          isRecord(entity) && typeof entity.app === "string"
            ? [entity.app]
            : [],
        ),
      );
      const [only] = apps;
      if (apps.size === 1 && only) {
        step.icon = { kind: "app", app: only };
        const appName = appNames.get(only);
        if (appName) step.text = words.checkedApp(appName);
      }
    }
    if (name === "device_command" && value) {
      const kind = typeof value.kind === "string" ? value.kind : "";
      const device = deviceIn(overview, value.device);
      const change =
        kind === "light"
          ? lightChange(value.before, value.state, words, number)
          : (() => {
              const after = stateWords(kind, value.state, words, degrees());
              if (after === undefined) return undefined;
              const before = stateWords(kind, value.before, words, degrees());
              return before === undefined || before === after
                ? { after }
                : { before, after };
            })();
      if (device && change) step.devices = [{ name: device.name, ...change }];
    }
    if (name === "run" && value && isRecord(value.result)) {
      const failed = value.result.failed;
      if (Array.isArray(failed) && failed.length > 0) {
        if (
          typeof value.result.switched === "number" &&
          value.result.switched > 0
        ) {
          step.changed = true;
        }
        step.devices = failed
          .flatMap((each: unknown) => {
            const device = isRecord(each)
              ? deviceIn(overview, each.device)
              : undefined;
            return device
              ? [{ name: device.name, after: words.notChanged, failed: true }]
              : [];
          })
          .slice(0, requestStepLimits.devices) as RequestStepDevice[];
        step.state = "failed";
        return;
      }
    }
    step.state = "done";
  }

  return {
    /** Which of the tools offered to the model only read. */
    tools(tools: readonly ModelTool[]) {
      readOnly.clear();
      for (const tool of tools) {
        if (tool.readOnly) readOnly.add(tool.name);
      }
    },
    /** A tool call as it starts; its answer, or null for none, as it ends. */
    tool(name: string, input: Record<string, unknown>) {
      const step = started(name, input);
      const entry: Extract<Entry, { kind: "action" }> | undefined = step
        ? { kind: "action", step, input }
        : undefined;
      if (entry) {
        entry.step.id = entries.length;
        entries.push(entry);
        changes();
      }
      return (answer: AiToolAnswer | null) => {
        if (answer && !answer.isError) learn(name, answer);
        if (!entry) return;
        if (answer === null) entry.step.state = "failed";
        else if (
          isRecoverableRefusal(answer) &&
          !(name === "lights" && Array.isArray(parsed(answer)?.lights))
        ) {
          entry.dropped = true;
        } else finished(name, entry.step, input, answer);
        changes();
      };
    },

    /** The model starts working out an answer; it ends when its answer does. */
    thinking() {
      const entry: Entry = {
        kind: "thinking",
        id: entries.length,
        startedAt: now(),
      };
      entries.push(entry);
      changes();
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        entry.seconds = Math.max(
          1,
          Math.round((now() - entry.startedAt) / 1000),
        );
        changes();
      };
    },

    /** Every step, finished: what a reply lists. */
    finished(): RequestStep[] {
      return list().map((step) => {
        if (step.state !== "running") return { ...step };
        return step.kind === "thinking"
          ? { ...step, state: "done", seconds: 1 }
          : { ...step, state: "done" };
      });
    },
  };
}

export type Steps = ReturnType<typeof createSteps>;
