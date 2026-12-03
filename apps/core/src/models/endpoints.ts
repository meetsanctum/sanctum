import {
  compare,
  type ModelChoice,
  type ModelProvider,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { addressText, isHomeAddress, type HomeAddress } from "./addresses.js";
import {
  boundedFetch,
  ModelError,
  problemOfError,
  problemOfStatus,
  type ModelApi,
  type ModelEndpoint,
} from "./client.js";

const compareNames = compare("en");

// Where each kind of source answers. Ollama on Sanctum is reached at the
// address the manager gives for its service, never one typed in; a
// computer's Ollama over HTTP at the address it was added with, on the
// home's network only; a provider only at its own fixed address, over HTTPS
// on the public internet. None follows a redirect.

/** The two ways out: to the home's network, and to the public internet. */
export type ModelFetchers = {
  home: typeof fetch;
  internet: typeof fetch;
};

// Each provider's fixed address, and the SDK's provider that speaks to it.
const providers = {
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", api: "compatible" },
  anthropic: { baseUrl: "https://api.anthropic.com/v1", api: "anthropic" },
  openai: { baseUrl: "https://api.openai.com/v1", api: "openai" },
} as const satisfies Record<ModelProvider, { baseUrl: string; api: ModelApi }>;

/**
 * What a source is reached by: the manager's address for Ollama on
 * Sanctum, a computer's address, or a provider's key.
 */
export type SourceReach =
  | { kind: "sanctum"; url: string }
  | { kind: "computer"; address: HomeAddress }
  | { kind: ModelProvider; key: string };

/** Ollama in the home: on Sanctum or on a computer. */
export type OllamaReach = Extract<
  SourceReach,
  { kind: "sanctum" | "computer" }
>;

export function endpointOf(
  reach: SourceReach,
  fetchers: ModelFetchers,
): ModelEndpoint {
  if (reach.kind === "sanctum") {
    return {
      api: "compatible",
      baseUrl: `${reach.url}/v1`,
      fetch: fetchers.home,
    };
  }
  if (reach.kind === "computer") {
    // Checked again each time: the address was the household's to type.
    if (!isHomeAddress(reach.address.host)) {
      throw new ModelError("refused", "not an address in the home");
    }
    return {
      api: "compatible",
      baseUrl: `http://${addressText(reach.address)}/v1`,
      fetch: fetchers.home,
    };
  }
  return {
    ...providers[reach.kind],
    key: reach.key,
    fetch: fetchers.internet,
  };
}

const listTimeoutMs = 10_000;

async function getJson(
  fetcher: typeof fetch,
  url: string,
  key: string | undefined,
  signal?: AbortSignal,
  headers: Record<string, string> = key
    ? { authorization: `Bearer ${key}` }
    : {},
) {
  const timeout = AbortSignal.timeout(listTimeoutMs);
  const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    // A list is read whole before it's checked, so it's held to the same
    // byte limit as an answer.
    response = await boundedFetch(fetcher)(url, { headers, signal: both });
  } catch (error) {
    // A request that fails before any answer reached nothing.
    throw both.aborted
      ? problemOfError(error, both)
      : new ModelError("unreachable");
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const problem = problemOfStatus(response.status);
    throw new ModelError(!key || problem === "model" ? "answer" : problem);
  }
  try {
    return (await response.json()) as unknown;
  } catch (error) {
    if (both.aborted || error instanceof ModelError) {
      throw problemOfError(error, both);
    }
    throw new ModelError("answer", "the list isn't JSON");
  }
}

const ollamaTags = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number().optional(),
      remote_host: z.string().optional(),
      remote_model: z.string().optional(),
    }),
  ),
});
const openAiModels = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string().optional() })),
});
const anthropicModels = z.object({
  data: z.array(
    z.object({ id: z.string().min(1), display_name: z.string().optional() }),
  ),
});

/**
 * How an Ollama tag reads, such as qwen3:8b as Qwen3 8B, llama3.2:3b as
 * Llama3.2 3B and gemma3:latest as Gemma3.
 */
export function ollamaModelName(tag: string): string {
  const [name = tag, variant] = tag.split(":");
  const named = name.charAt(0).toUpperCase() + name.slice(1);
  if (!variant || variant === "latest") return named;
  return /^\d+(\.\d+)?[bkm]$/i.test(variant)
    ? `${named} ${variant.toUpperCase()}`
    : `${named} ${variant}`;
}

// OpenAI's list holds every model of the account's, speech and images
// among them; only those that chat and call tools are offered.
const openAiChat = (id: string) =>
  /^(gpt-|o\d|chatgpt-)/.test(id) &&
  !/(audio|realtime|transcribe|tts|image|search|embedding|instruct)/.test(id);

// A model Ollama passes on to ollama.com, which would not run in the home:
// one it marks remote, or one by a cloud model's name, such as
// gpt-oss:120b-cloud or gemma4:cloud.
const isRemote = (model: z.infer<typeof ollamaTags>["models"][number]) =>
  Boolean(model.remote_host || model.remote_model) ||
  /(^|[:-])cloud$/.test(model.name);

async function ollamaTagsAt(
  fetcher: typeof fetch,
  baseUrl: string,
  signal?: AbortSignal,
) {
  const found = ollamaTags.safeParse(
    await getJson(fetcher, `${baseUrl}/api/tags`, undefined, signal),
  );
  if (!found.success) throw new ModelError("answer", "not Ollama's list");
  return found.data.models;
}

// Ollama's own models, leaving out its cloud models.
async function ollamaModels(
  fetcher: typeof fetch,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<ModelChoice[]> {
  return (await ollamaTagsAt(fetcher, baseUrl, signal))
    .filter((model) => !isRemote(model))
    .map((model) => ({
      id: model.name,
      name: ollamaModelName(model.name),
      ...(model.size === undefined ? {} : { size: model.size }),
    }))
    .sort((a, b) => compareNames(a.name, b.name));
}

/**
 * Has Ollama load a model and keep it loaded, so the first question after
 * a restart doesn't wait for it.
 */
export async function warmOllama(
  fetcher: typeof fetch,
  baseUrl: string,
  model: string,
  signal: AbortSignal,
) {
  const response = await fetcher(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, keep_alive: -1 }),
    redirect: "error",
    signal,
  });
  await response.body?.cancel().catch(() => {});
  if (!response.ok) throw new ModelError(problemOfStatus(response.status));
}

// Where Ollama answers, on Sanctum or on a computer in the home.
function ollamaAt(reach: OllamaReach) {
  if (reach.kind === "sanctum") return reach.url;
  if (!isHomeAddress(reach.address.host)) {
    throw new ModelError("refused", "not an address in the home");
  }
  return `http://${addressText(reach.address)}`;
}

/**
 * Where a model of Ollama's in the home runs: there, on ollama.com through
 * it, or nowhere since it's gone. A tag can be removed, or replaced by a
 * cloud model under the same name, after it was chosen.
 */
export async function ollamaModelWhere(
  reach: OllamaReach,
  fetchers: ModelFetchers,
  model: string,
  signal?: AbortSignal,
): Promise<"here" | "remote" | "gone"> {
  const found = (
    await ollamaTagsAt(fetchers.home, ollamaAt(reach), signal)
  ).find((each) => each.name === model);
  if (!found) return "gone";
  return isRemote(found) ? "remote" : "here";
}

export async function requireLocalOllama(
  reach: OllamaReach,
  fetchers: ModelFetchers,
  model: string,
  signal?: AbortSignal,
  onRemote?: () => void,
) {
  const where = await ollamaModelWhere(reach, fetchers, model, signal);
  signal?.throwIfAborted();
  if (where === "remote") {
    onRemote?.();
    throw new ModelError("remote");
  }
  if (where === "gone") throw new ModelError("model");
}

/** Guard sends to an Ollama model, including retries. */
export function checkedEndpointOf(
  reach: SourceReach,
  fetchers: ModelFetchers,
  model: string,
  onRemote?: () => void,
): ModelEndpoint {
  const endpoint = endpointOf(reach, fetchers);
  if (reach.kind !== "computer" && reach.kind !== "sanctum") return endpoint;
  // The manager disables cloud forwarding on Sanctum, so consecutive sends
  // can briefly reuse a successful check without risking a cloud request.
  const localForMs = 5_000;
  let localUntil = -Infinity;
  return {
    ...endpoint,
    async fetch(input, init) {
      const signal = init?.signal ?? undefined;
      if (reach.kind === "computer" || performance.now() >= localUntil) {
        await requireLocalOllama(reach, fetchers, model, signal, onRemote);
        if (reach.kind === "sanctum")
          localUntil = performance.now() + localForMs;
      }
      signal?.throwIfAborted();
      return endpoint.fetch(input, init);
    },
  };
}

/** The models a source offers, for the household to choose from. */
export async function listModels(
  reach: SourceReach,
  fetchers: ModelFetchers,
  signal?: AbortSignal,
): Promise<ModelChoice[]> {
  switch (reach.kind) {
    case "sanctum":
    case "computer":
      return ollamaModels(fetchers.home, ollamaAt(reach), signal);
    case "openrouter": {
      // The key is checked on its own, since the list of models is public.
      await getJson(
        fetchers.internet,
        `${providers.openrouter.baseUrl}/key`,
        reach.key,
        signal,
      );
      const found = openAiModels.safeParse(
        await getJson(
          fetchers.internet,
          `${providers.openrouter.baseUrl}/models?supported_parameters=tools`,
          reach.key,
          signal,
        ),
      );
      if (!found.success) throw new ModelError("answer", "not a model list");
      return found.data.data
        .map((model) => ({ id: model.id, name: model.name ?? model.id }))
        .sort((a, b) => compareNames(a.name, b.name));
    }
    case "anthropic": {
      // Anthropic's own headers; a key's models fit in one page of 1,000.
      const found = anthropicModels.safeParse(
        await getJson(
          fetchers.internet,
          `${providers.anthropic.baseUrl}/models?limit=1000`,
          reach.key,
          signal,
          { "x-api-key": reach.key, "anthropic-version": "2023-06-01" },
        ),
      );
      if (!found.success) throw new ModelError("answer", "not a model list");
      return found.data.data
        .map((model) => ({
          id: model.id,
          name: model.display_name || model.id,
        }))
        .sort((a, b) => compareNames(a.name, b.name));
    }
    case "openai": {
      const found = openAiModels.safeParse(
        await getJson(
          fetchers.internet,
          `${providers.openai.baseUrl}/models`,
          reach.key,
          signal,
        ),
      );
      if (!found.success) throw new ModelError("answer", "not a model list");
      return found.data.data
        .filter((model) => openAiChat(model.id))
        .map((model) => ({ id: model.id, name: model.id }))
        .sort((a, b) => compareNames(a.name, b.name));
    }
  }
}
