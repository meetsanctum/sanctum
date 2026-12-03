import {
  modelProviders,
  type ModelProblem,
  type ModelProvider,
  type ModelSourceInfo,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { list } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";

// The words Settings uses for the home's AI models: each source by its
// model and where it runs, how its last check went, and what to do when it
// doesn't answer.

export const modelsTitle = "AI Models";

export const providerNames: Record<ModelProvider, string> = {
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
};

/** The providers by name, as one choice among them: "A, B or C". */
export const providerList = list(
  "en",
  modelProviders.map((provider) => providerNames[provider]),
  "disjunction",
);

/** Where the home's AI model can run, as Add a source names each place. */
export const placeNames = {
  sanctum: `On ${productName}`,
  computer: "On a computer in your home",
  provider: "With an AI provider",
} as const;

export type Place = keyof typeof placeNames;

/** What each place needs, under its name. */
export const placeDetails: Record<Place, string> = {
  sanctum: "With the Ollama app.",
  computer: "A Mac or PC that runs Ollama.",
  provider: `${providerList}, with your own API key.`,
};

/**
 * Whether what's asked stays in the home. Sanctum lists only a computer's
 * local models, never Ollama's cloud ones, so what's asked stays on that
 * computer.
 */
export const placePrivacy: Record<Place, string> = {
  sanctum: "What you ask stays in your home",
  computer: "What you ask stays in your home",
  provider: "What you ask leaves your home",
};

const placesWithoutSanctum = ["computer", "provider"] as const;
const places = ["sanctum", ...placesWithoutSanctum] as const;

export function availablePlaces(supportsSanctum: boolean) {
  return supportsSanctum ? places : placesWithoutSanctum;
}

/** A source as people read it, such as "Qwen3 8B on Office Mac". */
export function sourceName(source: ModelSourceInfo) {
  switch (source.kind) {
    case "sanctum":
      return `${source.modelName} on ${productName}`;
    case "computer":
      return `${source.modelName} on ${source.computer ?? source.address}`;
    default:
      return `${source.modelName} with ${providerNames[source.kind]}`;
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
export function otherName(other: ModelSourceInfo, beside: ModelSourceInfo) {
  if (samePlace(other, beside)) return ownName(other, beside);
  return sourceName({ ...other, modelName: ownName(other) });
}

/** What runs it or reaches it, under its name: its name says where. */
export function sourceDetail(source: ModelSourceInfo) {
  switch (source.kind) {
    case "sanctum":
      return "Ollama";
    case "computer":
      return `Ollama at ${source.address}`;
    default:
      return `Key ending in ${source.keyEnd}`;
  }
}

/** Why a source gave no answer, and what to do about it. */
export function problemText(
  problem: ModelProblem,
  where: { kind: ModelSourceInfo["kind"]; address?: string },
) {
  const provider =
    where.kind === "computer" || where.kind === "sanctum"
      ? ""
      : providerNames[where.kind];
  if (where.kind === "sanctum") {
    switch (problem) {
      case "unreachable":
        return "Ollama isn't answering. Check that the Ollama app is running.";
      case "timeout":
        return `It took too long to answer. A model that's large for ${productName} can be slow at first: check again in a minute.`;
      case "model":
        return "That model isn't on Ollama any more. Choose another.";
      case "remote":
        return `That model now runs on ollama.com, not on ${productName}. Choose one that runs here.`;
      default:
        return `Its answer didn't make sense to ${productName}.`;
    }
  }
  switch (problem) {
    case "unreachable":
      return where.kind === "computer"
        ? `Nothing answered at ${where.address ?? "that address"}. Check that Ollama is running there and listens on your network: on that computer, set OLLAMA_HOST to 0.0.0.0 and start Ollama again.`
        : `${provider} didn't answer. Check your home's connection to the internet.`;
    case "timeout":
      return where.kind === "computer"
        ? "It took too long to answer. A model that's large for that computer can be slow at first: check again in a minute."
        : `${provider} took too long to answer.`;
    case "key":
      return `${provider || "The source"} didn't take that key. Check it in your account there.`;
    case "model":
      return "That model isn't there any more. Choose another.";
    case "remote":
      return "That model now runs on ollama.com, not on that computer. Choose one that runs there.";
    case "refused":
      return where.kind === "computer"
        ? "That isn't an address on your home's network, such as 192.168.1.40."
        : `${provider} refused the question.`;
    case "answer":
      return `Its answer didn't make sense to ${productName}.`;
  }
}

export type CheckLine = { text: string; tone: "problem" | "plain" };

/** An Ollama refusal during a check comes from the model request. */
export function checkProblemText(
  problem: ModelProblem,
  source: ModelSourceInfo,
) {
  return problem === "refused" && source.kind === "computer"
    ? "Ollama refused the check. The model may not support tools."
    : problemText(problem, source);
}

/**
 * What a source's row says of its check: while one runs, or when the last
 * one needs attention. A check that went well says nothing here; the dialog
 * that ran it said how it went.
 */
export function checkLine(
  clock: HomeClock,
  source: ModelSourceInfo,
): CheckLine | undefined {
  if (source.checking) {
    return { text: "Checking: asking it a short question", tone: "plain" };
  }
  if (source.remote) {
    return { text: checkProblemText("remote", source), tone: "problem" };
  }
  const check =
    source.remote === false && source.check?.problem === "remote"
      ? undefined
      : source.check;
  if (
    source.downSince &&
    (check?.outcome !== "failed" || check.problem === "unreachable")
  ) {
    const where =
      source.kind === "sanctum"
        ? "Check that the Ollama app is running."
        : source.kind === "computer"
          ? `Check that ${source.computer ?? "the computer"} is awake and Ollama is running there.`
          : "Check your home's connection to the internet.";
    return {
      text: `Not answering since ${clock.timeText(new Date(source.downSince))}. ${where}`,
      tone: "problem",
    };
  }
  switch (check?.outcome) {
    case undefined:
    case "answered":
      return undefined;
    case "noTool":
      return {
        text: "Answered, but may not use your home's AI tools well or act on your devices",
        tone: "plain",
      };
    case "failed":
      return {
        text: checkProblemText(check.problem ?? "answer", source),
        tone: "problem",
      };
  }
}

/**
 * What a check uses at a provider, said as a ceiling: the question is a
 * hundred or so tokens, and the answer stops at 1,024, which a model that
 * thinks first can reach. Who charges for it goes unsaid: it's the
 * provider, and some models there are free.
 */
export const checkCostText = "The check uses up to about 1,000 tokens.";

/** A model's download, such as 5.2 GB. */
export function sizeText(bytes: number) {
  return bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
