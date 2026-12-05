import {
  modelProviders,
  type Language,
  type ModelProblem,
  type ModelProvider,
  type ModelSourceInfo,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { list, number } from "@meetsanctum/app-sdk/words";

import { setupEntryWords } from "../activity/setup-words";
import { modelsWords } from "./words";

// How Settings words the home's AI models: each source by its model, where
// it runs and whether that's Local or Cloud, how its last check went, and
// what to do when it doesn't answer.

export const providerNames: Record<ModelProvider, string> = {
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
};

export type Place = "sanctum" | "computer" | "provider";

/** What a place needs, under its name. */
export function placeDetail(language: Language, place: Place) {
  const words = modelsWords[language];
  switch (place) {
    case "sanctum":
      return words.sanctumDetail;
    case "computer":
      return words.computerDetail;
    default:
      return words.providerDetail(
        list(
          language,
          modelProviders.map((provider) => providerNames[provider]),
          "disjunction",
        ),
      );
  }
}

/**
 * Whether a model runs in the home or online, as Settings marks it: Local
 * runs on Sanctum or a computer in the home, Cloud with a provider online.
 * Only these two, since what a provider keeps differs by provider and
 * model.
 */
export type LocalOrCloud = "local" | "cloud";

/** Where a place runs its models: Sanctum lists only Ollama's local ones. */
export function placeLocalOrCloud(place: Place): LocalOrCloud {
  return place === "provider" ? "cloud" : "local";
}

/**
 * Where a source's model runs. Ollama passes its cloud models on to
 * ollama.com, so an Ollama model found running there is Cloud, though
 * Ollama runs in the home.
 */
export function sourceLocalOrCloud(source: ModelSourceInfo): LocalOrCloud {
  return (source.kind === "sanctum" || source.kind === "computer") &&
    !(source.remote ?? source.check?.problem === "remote")
    ? "local"
    : "cloud";
}

const placesWithoutSanctum = ["computer", "provider"] as const;
const places = ["sanctum", ...placesWithoutSanctum] as const;

export function availablePlaces(supportsSanctum: boolean) {
  return supportsSanctum ? places : placesWithoutSanctum;
}

/** A source as people read it, such as "Qwen3 8B on Office Mac". */
export function sourceName(language: Language, source: ModelSourceInfo) {
  const words = setupEntryWords[language].models;
  switch (source.kind) {
    case "sanctum":
      return words.onSanctum(source.modelName);
    case "computer": {
      const computer = source.computer ?? source.address;
      return computer
        ? words.on(source.modelName, computer)
        : words.onAComputer(source.modelName);
    }
    default:
      return words.with(source.modelName, providerNames[source.kind]);
  }
}

/**
 * A provider's name for a model can lead with its maker, such as
 * "Anthropic: Claude Sonnet 5.5": the maker and the model's own name.
 */
const makerAndName = /^([^:]{1,40}):\s+(.+)$/;

export function makerOf(modelName: string) {
  const named = makerAndName.exec(modelName);
  return named
    ? { maker: named[1]!.trim(), name: named[2]!.trim() }
    : { name: modelName };
}

function samePlace(a: ModelSourceInfo, b: ModelSourceInfo) {
  return (
    a.kind === b.kind && (a.kind !== "computer" || a.address === b.address)
  );
}

/** A model by its own name, with its maker if it shares that name. */
export function ownName(source: ModelSourceInfo, beside?: ModelSourceInfo) {
  const name = makerOf(source.modelName).name;
  if (
    beside &&
    samePlace(source, beside) &&
    source.model !== beside.model &&
    name === makerOf(beside.modelName).name
  ) {
    return source.modelName === beside.modelName
      ? `${source.modelName} (${source.model})`
      : source.modelName;
  }
  return name;
}

/**
 * Another source beside one being talked about: by its own name, with where
 * it runs only when that differs, such as "Qwen3 8B on Office Mac" beside a
 * provider's model.
 */
export function otherName(
  language: Language,
  other: ModelSourceInfo,
  beside: ModelSourceInfo,
) {
  if (samePlace(other, beside)) return ownName(other, beside);
  return sourceName(language, { ...other, modelName: ownName(other) });
}

/** What runs it or reaches it, under its name: its name says where. */
export function sourceDetail(language: Language, source: ModelSourceInfo) {
  const words = modelsWords[language];
  switch (source.kind) {
    case "sanctum":
      return words.ollama;
    case "computer":
      return source.address ? words.ollamaAt(source.address) : words.ollama;
    default:
      return words.keyEnding(source.keyEnd ?? "");
  }
}

/** Why a source gave no answer, and what to do about it. */
export function problemText(
  language: Language,
  problem: ModelProblem,
  where: { kind: ModelSourceInfo["kind"]; address?: string },
) {
  const words = modelsWords[language].problems;
  if (where.kind === "sanctum") {
    switch (problem) {
      case "unreachable":
      case "timeout":
      case "model":
      case "remote":
        return words.sanctum[problem];
      default:
        return words.answer;
    }
  }
  if (where.kind === "computer") {
    switch (problem) {
      case "unreachable":
        return words.nothingAt(where.address);
      case "timeout":
        return words.computerTimeout;
      case "key":
        return words.key();
      case "refused":
        return words.notOnNetwork;
    }
  } else {
    const provider = providerNames[where.kind];
    switch (problem) {
      case "unreachable":
        return words.providerDidntAnswer(provider);
      case "timeout":
        return words.providerTimeout(provider);
      case "key":
        return words.key(provider);
      case "refused":
        return words.providerRefused(provider);
    }
  }
  switch (problem) {
    case "model":
      return words.model;
    case "remote":
      return words.remote;
    default:
      return words.answer;
  }
}

export type CheckLine = { text: string; tone: "problem" | "plain" };

/** An Ollama refusal during a check comes from the model request. */
export function checkProblemText(
  language: Language,
  problem: ModelProblem,
  source: ModelSourceInfo,
) {
  return problem === "refused" && source.kind === "computer"
    ? modelsWords[language].problems.checkRefused
    : problemText(language, problem, source);
}

/**
 * What a source's row says of its check: while one runs, or when the last
 * one needs attention. A check that went well says nothing here; the dialog
 * that ran it said how it went.
 */
export function checkLine(
  language: Language,
  clock: HomeClock,
  source: ModelSourceInfo,
): CheckLine | undefined {
  const words = modelsWords[language];
  if (source.checking) {
    return { text: words.checking, tone: "plain" };
  }
  if (source.remote) {
    return {
      text: checkProblemText(language, "remote", source),
      tone: "problem",
    };
  }
  const check =
    source.remote === false && source.check?.problem === "remote"
      ? undefined
      : source.check;
  if (
    source.downSince &&
    (check?.outcome !== "failed" || check.problem === "unreachable")
  ) {
    const time = clock.timeText(new Date(source.downSince));
    return {
      text:
        source.kind === "sanctum"
          ? words.downSince.sanctum(time)
          : source.kind === "computer"
            ? words.downSince.computer(time, source.computer)
            : words.downSince.provider(time),
      tone: "problem",
    };
  }
  switch (check?.outcome) {
    case undefined:
    case "answered":
      return undefined;
    case "noTool":
      return { text: words.noTool, tone: "plain" };
    case "failed":
      return {
        text: checkProblemText(language, check.problem ?? "answer", source),
        tone: "problem",
      };
  }
}

/** A model's download, such as 5.2 GB. */
export function sizeText(language: Language, bytes: number) {
  return bytes >= 1e9
    ? `${number(language, bytes / 1e9, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`
    : `${number(language, Math.max(1, Math.round(bytes / 1e6)))} MB`;
}
