import {
  ActionError,
  defineAction,
  defineApp,
  type AppContext,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { createDownloads, type Downloads } from "./downloads.js";
import {
  capacityOf,
  fits,
  hostCheck,
  modelName,
  offeredModels,
} from "./models.js";
import { createOllama, type Ollama } from "./ollama.js";
import { inEachLanguage } from "./words.js";

// Ollama: AI models on Sanctum itself. The manager runs Ollama for it (the
// `ollama` service), and the app manages its models: its page checks what
// this Sanctum has, offers models that fit, downloads one with its progress,
// stops a download and removes a model. Ollama's models stay on Sanctum, and
// what's asked of them never leaves the home. The page is in ./ui.

// We pass model IDs back exactly as Ollama lists them, including namespaced
// names. Downloads check the catalog and removal checks the installed list.
const modelId = z.string().min(1);

const hostShape = z.object({
  processor: z.object({
    name: z.string().nullable(),
    cores: z.number(),
    isLikelySlow: z.boolean(),
  }),
  memory: z
    .object({ totalBytes: z.number(), roomBytes: z.number() })
    .nullable(),
  storage: z.object({ freeBytes: z.number() }).nullable(),
});

const capacityShape = z.object({
  neededBytes: z.number(),
  roomBytes: z.number(),
  state: z.enum(["fits", "tight", "tooLarge"]),
});

const statusShape = z.object({
  /** Whether Ollama answered: it may still be starting, or downloading itself. */
  isAnswering: z.boolean(),
  host: hostShape,
  models: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sizeBytes: z.number(),
      memoryBytes: z.number().nullable(),
    }),
  ),
  downloads: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      completedBytes: z.number(),
      totalBytes: z.number(),
      bytesPerSecond: z.number().optional(),
      problem: z.string().optional(),
      problemCode: z.literal("interrupted").optional(),
    }),
  ),
  // Those not here yet, smallest first, with what each takes of the memory
  // and storage free, those that don't fit too.
  offered: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sizeBytes: z.number(),
      memoryBytes: z.number(),
      memory: capacityShape.nullable(),
      storage: capacityShape.nullable(),
      fits: z.boolean(),
    }),
  ),
});

export type OllamaStatus = z.infer<typeof statusShape>;

/** The app, with Ollama's fetch a test may replace. */
export function createOllamaApp(options: { fetch?: typeof fetch } = {}) {
  let connection:
    { ollama: Ollama; downloads: Downloads; memoryBytes?: number } | undefined;

  async function connect(ctx: AppContext) {
    if (connection) return connection;
    const service = await ctx.services.connection("ollama");
    if (connection) return connection;
    const url = service.http?.url;
    if (!url) throw new Error("The manager gave no address for Ollama");
    const ollama = createOllama(url, options.fetch);
    connection = {
      ollama,
      downloads: createDownloads(ollama, (message) => ctx.log(message)),
      memoryBytes:
        typeof service.memoryBytes === "number"
          ? service.memoryBytes
          : undefined,
    };
    return connection;
  }

  const status = defineAction({
    id: "ollama.status",
    title: inEachLanguage((words) => words.actions.status),
    tier: "read",
    input: z.object({}),
    output: statusShape,
    async run(ctx) {
      const { ollama, downloads, memoryBytes } = await connect(ctx);
      const [resources, models] = await Promise.all([
        ctx.host.resources(),
        ollama.models().catch(() => null),
      ]);
      const check = hostCheck(resources, memoryBytes);
      const underWay = downloads.list();
      const here = new Set([
        ...(models ?? []).map((model) => model.id),
        ...underWay.map((download) => download.id),
      ]);
      const reservedBytes = downloads.reservedBytes();
      return {
        isAnswering: models !== null,
        host: check,
        models: (models ?? []).map((model) => ({
          id: model.id,
          name: modelName(model.id),
          sizeBytes: model.sizeBytes,
          memoryBytes:
            offeredModels.find((offered) => offered.id === model.id)
              ?.memoryBytes ?? null,
        })),
        downloads: underWay.map((download) => ({
          ...download,
          name: modelName(download.id),
        })),
        offered: offeredModels
          .filter((model) => !here.has(model.id))
          .map((model) => ({
            ...model,
            ...capacityOf(model, check, reservedBytes),
            fits: fits(model, check, reservedBytes),
          })),
      };
    },
  });

  const download = defineAction({
    id: "ollama.download",
    title: inEachLanguage((words) => words.actions.download),
    tier: "write",
    input: z.object({
      model: modelId,
      // The household read that this Sanctum is likely too slow.
      anyway: z.boolean().optional(),
    }),
    output: z.object({}),
    async run(ctx, { model, anyway }) {
      const offered = offeredModels.find((each) => each.id === model);
      if (!offered) throw new ActionError("not_found");
      const connected = await connect(ctx);
      const { ollama, downloads, memoryBytes } = connected;
      if (downloads.isRunning(model)) return {};
      if ((await ollama.models()).some((each) => each.id === model)) return {};
      const check = hostCheck(await ctx.host.resources(), memoryBytes);
      if (connection !== connected) throw new ActionError("conflict");
      if (downloads.isRunning(model)) return {};
      if (
        !fits(offered, check, downloads.reservedBytes()) ||
        (check.processor.isLikelySlow && !anyway)
      ) {
        throw new ActionError("conflict");
      }
      downloads.start(offered);
      return {};
    },
  });

  const stop = defineAction({
    id: "ollama.stop",
    title: inEachLanguage((words) => words.actions.stop),
    tier: "write",
    input: z.object({ model: modelId }),
    output: z.object({}),
    async run(ctx, { model }) {
      const { downloads } = await connect(ctx);
      downloads.stop(model);
      return {};
    },
  });

  const remove = defineAction({
    id: "ollama.remove",
    title: inEachLanguage((words) => words.actions.remove),
    tier: "destructive",
    input: z.object({ model: modelId }),
    output: z.object({}),
    async run(ctx, { model }) {
      const { ollama, downloads } = await connect(ctx);
      const models = await ollama.models();
      if (!models.some((each) => each.id === model)) {
        throw new ActionError("not_found");
      }
      downloads.stop(model);
      await ollama.remove(model);
      return {};
    },
  });

  return defineApp({
    id: "sanctum.ollama",
    name: inEachLanguage((words) => words.name),
    // 0.2.0: its manifest and page in English and German.
    // 0.2.1: asks for the core whose app API takes words in more than one language.
    // 0.2.2: its summary says its models run locally, as AI Models does.
    version: "0.2.2",
    core: "^2.1.0",
    summary: inEachLanguage((words) => words.summary),
    icon: { glyph: "cpu", color: "iris" },
    pages: ["main"],
    permissions: [
      {
        id: "services:ollama",
        reason: inEachLanguage((words) => words.reason),
        needed: true,
      },
    ],
    actions: [status, download, stop, remove],
    events: [],
    async start(ctx) {
      await connect(ctx);
    },
    async stop() {
      connection?.downloads.stopAll();
      connection = undefined;
    },
  });
}

export default createOllamaApp();
