import { z } from "zod";

// The home's AI models, as Settings shows and changes them: the sources the
// household added, one of them in use, each with how its last check went and
// the tokens it used. A source is Ollama on Sanctum itself, which the
// manager runs for the Ollama app; Ollama on a computer in the home, reached
// at a private address; or a provider reached with an API key, which the
// core keeps and never hands back.
//
// Apps that hold `models.use` ask the source in use through the core, with
// ctx.models, and only within a turn: a call from a person or a shared
// device to an action that declares `turn: true`. Answers stream by handle.

/** The AI providers a source can be, each reached with its own API key. */
export const modelProviders = ["openrouter", "anthropic", "openai"] as const;
export type ModelProvider = (typeof modelProviders)[number];
export type ModelSourceKind = "sanctum" | "computer" | ModelProvider;

/** Ollama's port when nobody changed it. */
export const ollamaPort = 11434;

/** One model a source offers, as its list names it. */
export type ModelChoice = {
  id: string;
  name: string;
  /** Its download, in bytes, where the source says. */
  size?: number;
};

/** How a source's last check went. */
export type ModelCheck = {
  at: string;
  /**
   * `answered`: it answered and called the tool; `noTool`: it answered
   * without calling it; `failed`: no answer, with the problem.
   */
  outcome: "answered" | "noTool" | "failed";
  /** From asking to the first piece of the answer. */
  firstWordMs?: number;
  problem?: ModelProblem;
  /** The tokens the check read and wrote, which the source may charge for. */
  tokens?: number;
};

/** Why a source gave no answer, in words Settings turns into a sentence. */
export type ModelProblem =
  | "unreachable"
  | "timeout"
  | "key"
  | "model"
  // The model now runs on ollama.com, through Ollama in the home.
  | "remote"
  | "refused"
  | "answer";

export type ModelSourceInfo = {
  id: string;
  kind: ModelSourceKind;
  /** The model, by the source's id for it, such as qwen3:8b. */
  model: string;
  /** The model as people read it, such as Qwen3 8B. */
  modelName: string;
  /** A computer's name, such as Office Mac. */
  computer?: string;
  /** A computer's address, such as 192.168.1.40:11434. */
  address?: string;
  /** The end of a provider's key, such as 4f2a. */
  keyEnd?: string;
  inUse: boolean;
  check?: ModelCheck;
  /** While a check runs. */
  checking?: boolean;
  /** While the source in use doesn't answer, since when. */
  downSince?: string;
  /** Whether the selected Ollama model was found running on ollama.com. */
  remote?: boolean;
  /**
   * Tokens its model now read and wrote, today and the last 30 days with
   * today.
   */
  tokens: { today: number; month: number };
};

/** An app that may use the home's AI model, with the tokens its answers took. */
export type ModelAppInfo = {
  id: string;
  name: string;
  tokens: { today: number; month: number };
};

/**
 * The tokens used each day of the last 30, oldest first and today last, by
 * source and model, by app, and by Settings' checks.
 */
export type ModelUsage = {
  /** Each day, as YYYY-MM-DD in the home's time zone. */
  days: string[];
  /** One series per source, with all of its models' tokens. */
  sources: { id: string; tokens: number[] }[];
  /**
   * All current models in source order, followed by earlier models used in
   * these days, most recently used first. `model` and `modelName` are empty
   * for tokens counted before models were kept.
   */
  models: { id: string; model: string; modelName: string; tokens: number[] }[];
  apps: { id: string; tokens: number[] }[];
  checks: number[];
};

export type ModelsInfo = {
  sources: ModelSourceInfo[];
  apps: ModelAppInfo[];
  usage: ModelUsage;
};

/**
 * Looking at a source before adding it: Ollama on Sanctum, a computer's
 * address, or a key.
 */
export type LookAtModelSource =
  | { kind: "sanctum" }
  | { kind: "computer"; address: string }
  | { kind: ModelProvider; key: string };

export type ModelSourceLook =
  | { found: true; address?: string; models: ModelChoice[] }
  | { found: false; problem: ModelProblem; address?: string };

export type AddModelSource =
  | { kind: "sanctum"; model: string }
  | { kind: "computer"; address: string; computer: string; model: string }
  | { kind: ModelProvider; key: string; model: string };

export type ChangeModelSource = {
  computer?: string;
  key?: string;
  model?: string;
};

/** What lets an app ask the home's AI model, within a turn. */
export const modelsUsePermission = "models.use";

/**
 * The caps on a turn: the time to an answer's first piece, in the home and
 * with a provider; the whole turn, which is its action's time too; the tokens
 * one answer may write; and how many answers a turn may ask for.
 */
export const turnLimits = {
  firstPieceInHomeMs: 90_000,
  firstPieceWithProviderMs: 30_000,
  turnMs: 180_000,
  maxTokens: 4_096,
  answers: 8,
} as const;

/**
 * A call the model made to one of the tools it was given. Its input is what
 * the model wrote, parsed, or as text when it isn't valid JSON: check it
 * before the tool runs, and answer input that isn't an object with an error,
 * so the model can call again.
 */
export type ModelToolCall = { id: string; name: string; input: unknown };

/**
 * Where an earlier exchange's model was: `local`, a model in the home, or
 * `cloud`, one online.
 */
export const modelPlaces = ["local", "cloud"] as const;
export type ModelPlace = (typeof modelPlaces)[number];

/**
 * One message of what the model is given, in order. A message carried from
 * an earlier exchange says where that exchange was answered: the core
 * refuses a question with one answered `local` on its way to a model online.
 */
export type ModelMessage = (
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ModelToolCall[] }
  | { role: "tool"; toolCallId: string; content: string }
) & { answeredIn?: ModelPlace };

/** A tool the model may call: its name, what it does, and its input's JSON Schema. */
export type ModelTool = {
  name: string;
  description: string;
  /** The tool only reads, without changing anything in the home. */
  readOnly?: boolean;
  /** Claude requires object input and uses that type when it is omitted. */
  input: Record<string, unknown>;
};

/** The tokens an answer read and wrote. */
export type ModelTokens = { read: number; written: number };

/**
 * Why an answer stopped: it was done, it called tools, it reached its
 * tokens, it was cancelled (including when permission is taken away or the
 * turn ends), or no usable answer came from the source.
 */
export type ModelStop = "done" | "tool" | "limit" | "cancelled" | "unavailable";

/** A piece of an answer: text as it comes, each tool call whole, then one end. */
export type ModelAnswerPiece =
  | { type: "text"; text: string }
  | ({ type: "tool" } & ModelToolCall)
  | { type: "end"; stop: ModelStop; tokens: ModelTokens };

/** What an app asks the model. */
export type ModelQuestion = {
  messages: ModelMessage[];
  tools?: ModelTool[];
  /** At most `turnLimits.maxTokens`, which it is when left out. */
  maxTokens?: number;
};

/** The source in use as apps see it, never its address or key. */
export const modelSourceShownSchema = z.object({
  /** A computer's name, or the provider's, such as Office Mac or OpenRouter. */
  name: z.string(),
  /** The model, such as Qwen3 8B. */
  model: z.string(),
  /** Whether Sanctum sends requests to a device in the home. */
  inHome: z.boolean(),
  /** Since when it hasn't answered, as an ISO 8601 time, while it doesn't. */
  downSince: z.string().optional(),
});
export type ModelSourceShown = z.infer<typeof modelSourceShownSchema>;

/** An answer under way. Each reader sees its pieces from the start. */
export interface ModelAnswer extends AsyncIterable<ModelAnswerPiece> {
  /** Waits for the whole answer and gives its text. */
  text(): Promise<string>;
  /** Stops the answer; its end says `cancelled`. */
  cancel(): Promise<void>;
}
