import { defineApp, type RequestReply } from "@meetsanctum/app-sdk";
import assistant from "@meetsanctum/assistant";
import moods from "@meetsanctum/moods";
import { createNaturalLightApp } from "@meetsanctum/natural-light";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";

import type { ModelFetchers } from "../src/models/endpoints.js";
import { fakeSources } from "../test/models-support.js";
import { loadAppPackage, type AppPackage } from "../test/runner-apps.js";
import {
  claimed,
  get,
  post,
  testCore,
  type TestCore,
} from "../test/support.js";
import { everyLight, type EvalCase } from "./assistant-cases.js";
import type { DeviceShown, ToolCall } from "./assistant-grade.js";

// The home a case runs in: a core of its own, so no case's thread, limits or
// changes reach the next, with the apps a new home starts with and the
// devices `pnpm dev:seed` puts in its nine rooms, from the same fake driver
// (deploy/dev/apps/fake-lights), and the model the run was given. Weather
// is left out, since it needs the internet.
//
// A spoken request reaches the Assistant as a speaker's would, with how it
// came, the speaker's name and its room, but acts for the household's
// person: a speaker's turn acts only while the core hears it, which needs
// one listening. What the Assistant decides is the same.

/** The model a run asks, from the environment. */
export type EvalModel =
  | { kind: "computer"; address: string; model: string }
  | {
      kind: "openrouter" | "anthropic" | "openai";
      key: string;
      model: string;
    }
  // A fake Ollama answering "Done." to everything, to try the eval itself.
  | { kind: "fake" };

export function modelFromEnvironment(
  env: Record<string, string | undefined> = process.env,
): EvalModel {
  const kind = env.SANCTUM_EVAL_SOURCE ?? "computer";
  const model = env.SANCTUM_EVAL_MODEL;
  if (kind === "fake") return { kind };
  if (!model) throw new Error("Name the model in SANCTUM_EVAL_MODEL.");
  if (kind === "computer") {
    const address = env.SANCTUM_EVAL_ADDRESS;
    if (!address) {
      throw new Error(
        "Give the computer running Ollama in SANCTUM_EVAL_ADDRESS, such as 192.168.1.40.",
      );
    }
    return { kind, address, model };
  }
  if (kind === "openrouter" || kind === "anthropic" || kind === "openai") {
    const key = env.SANCTUM_EVAL_KEY;
    if (!key) throw new Error(`Give the ${kind} key in SANCTUM_EVAL_KEY.`);
    return { kind, key, model };
  }
  throw new Error(
    "SANCTUM_EVAL_SOURCE is computer, openrouter, anthropic, openai or fake.",
  );
}

/** The model's name for the report, never its key. */
export const modelName = (model: EvalModel) =>
  model.kind === "fake" ? "fake" : `${model.kind}:${model.model}`;

const fakeLights = fileURLToPath(
  new URL("../../../deploy/dev/apps/fake-lights", import.meta.url),
);
const catalogApp = (app: AppPackage["app"], folder: string): AppPackage => ({
  app,
  origin: "official",
  migrationsFolder: fileURLToPath(
    new URL(`../../../catalog/apps/${folder}/migrations`, import.meta.url),
  ),
});

// As the seed names a device: each word starting with a capital.
const seedName = (name: string) =>
  name.replace(/(^| )\p{L}/gu, (letter) => letter.toUpperCase());

// How every light and plug starts, as the fake driver starts them, and its
// two players.
const lightStarts = {
  on: false,
  brightness: 100,
  colorTemperature: 370,
};
const playerStarts: Record<string, Record<string, unknown>[]> = {
  "Living Room Box": [{ on: true }, { activity: "playing" }],
  "Office Speaker": [{ volume: 40 }, { muted: false }],
};

type Device = {
  id: string;
  name: string;
  driver: string;
  driverName: string;
  roomId: string | null;
  capabilities: {
    id: string;
    kind: string;
    state: Record<string, unknown> | null;
  }[];
};

// The kinds a request can change, whose states the eval compares; sensors
// change by the clock.
const changeable = new Set(["light", "switch", "media"]);

/** A media player's state without where it is in what plays, which moves. */
function comparable(kind: string, state: Record<string, unknown> | null) {
  if (kind !== "media" || !state) return state;
  const { media, ...rest } = state as { media?: Record<string, unknown> };
  if (!media) return rest;
  const { position: _p, positionAt: _at, artwork: _a, ...still } = media;
  return { ...rest, media: still };
}

export type EvalHome = Awaited<ReturnType<typeof evalHome>>;

/** A seeded home asking the run's model, ready for one case. */
export async function evalHome(model: EvalModel, language: "en" | "de") {
  const calls: ToolCall[] = [];
  // The Assistant as it is, with each of its tool calls written down.
  const recording = defineApp({
    ...assistant,
    async requests(ctx, request) {
      const ai: typeof ctx.ai = {
        list: () => ctx.ai.list(),
        async call(name, input) {
          const answer = await ctx.ai.call(name, input);
          calls.push({ name, input, isError: answer.isError });
          return answer;
        },
      };
      const wrapped = Object.create(ctx, {
        ai: { value: ai },
      }) as typeof ctx;
      await assistant.requests!.call(this, wrapped, request);
    },
  });
  const fake = model.kind === "fake" ? fakeSources() : undefined;
  if (fake) fake.ollama.answer = { text: ["Done."] };
  const fetchers: ModelFetchers = fake?.fetchers ?? {
    home: fetch,
    internet: fetch,
  };
  const lights = await loadAppPackage(fakeLights, "system");
  const coreHolder: { core?: TestCore } = {};
  const core = await testCore({
    apps: [
      { app: recording, origin: "official" },
      lights,
      catalogApp(moods, "moods"),
      catalogApp(
        createNaturalLightApp({ now: () => coreHolder.core!.now() }),
        "natural-light",
      ),
    ],
    modelFetchers: fetchers,
  });
  coreHolder.core = core;
  const person = await claimed(core);
  const as = { token: person.token };

  if (language === "de") {
    await must(post(core, "/api/places/home/update", { language: "de" }, as));
  }
  await addModel(core, model, as, fake);

  // The seed's rooms, and every fake device put in its room.
  const { seedRooms } = (await import(`${fakeLights}/home.js`)) as {
    seedRooms: Record<string, string[]>;
  };
  await vi.waitFor(
    async () => {
      const seen = await devices(core, person.token);
      const names = new Set(seen.map(({ driverName }) => driverName));
      if (
        !Object.values(seedRooms)
          .flat()
          .every((name) => names.has(name))
      ) {
        throw new Error("The fake devices haven't all registered yet");
      }
    },
    { timeout: 15_000, interval: 100 },
  );
  const byDriverName = new Map(
    (await devices(core, person.token)).map((device) => [
      device.driverName,
      device,
    ]),
  );
  const rooms = new Map<string, string>();
  for (const [room, names] of Object.entries(seedRooms)) {
    const { id } = (
      await must(post(core, "/api/places/rooms/add", { name: room }, as))
    ).json<{ id: string }>();
    rooms.set(room, id);
    for (const name of names) {
      await must(
        post(
          core,
          "/api/devices/update",
          { id: byDriverName.get(name)!.id, name: seedName(name), roomId: id },
          as,
        ),
      );
    }
  }

  async function shown(): Promise<Map<string, DeviceShown>> {
    const roomNames = new Map([...rooms].map(([name, id]) => [id, name]));
    return new Map(
      (await devices(core, person.token)).flatMap((device) => {
        const states = Object.fromEntries(
          device.capabilities
            .filter(({ kind }) => changeable.has(kind))
            .map(({ id, kind, state }) => [id, comparable(kind, state)]),
        );
        return Object.keys(states).length === 0
          ? []
          : [
              [
                device.name,
                {
                  name: device.name,
                  room: device.roomId ? roomNames.get(device.roomId)! : null,
                  states,
                },
              ],
            ];
      }),
    );
  }

  /**
   * Every light, plug and player as the seeded home starts them, then the
   * case's own starts: the fake driver keeps its devices' states from one
   * case's core to the next.
   */
  async function setUp(asked: EvalCase) {
    const all = await devices(core, person.token);
    const byName = new Map(all.map((device) => [device.name, device]));
    const send = async (name: string, command: Record<string, unknown>) => {
      const device = byName.get(name);
      const capability = device?.capabilities.find(({ kind }) =>
        changeable.has(kind),
      );
      if (!device || !capability) throw new Error(`No device ${name}`);
      await must(
        post(
          core,
          "/api/devices/command",
          { device: device.id, capability: capability.id, command },
          as,
        ),
      );
    };
    for (const name of everyLight) {
      await send(name, asked.start?.[name] ?? lightStarts);
    }
    for (const device of all) {
      if (device.capabilities.some(({ kind }) => kind === "switch")) {
        await send(device.name, asked.start?.[device.name] ?? { on: false });
      }
    }
    for (const [name, commands] of Object.entries(playerStarts)) {
      for (const command of commands) await send(name, command);
    }
    // Their reports reach the core.
    await new Promise((done) => setTimeout(done, 100));
  }

  /** Asks as the case says, and waits until the Assistant is done. */
  async function ask(asked: EvalCase) {
    calls.length = 0;
    const startedAt = Date.now();
    let finished: Promise<void> = Promise.resolve();
    const speaker = asked.from === "screen" ? null : asked.from;
    const room =
      speaker?.room != null
        ? { id: rooms.get(speaker.room)!, name: speaker.room }
        : null;
    let reply: RequestReply | null = null;
    let failed: string | undefined;
    try {
      reply = await core.apps.ask({
        actor: { kind: "user", id: person.person.id },
        key: person.client.id,
        who: { personId: person.person.id, clientId: person.client.id },
        asked: {
          text: asked.text,
          language: asked.language,
          how: speaker ? "spoken" : "typed",
          room,
          from: speaker
            ? { kind: "speaker", name: speaker.speaker }
            : { kind: "client", name: "Kitchen tablet" },
        } as Parameters<typeof core.apps.ask>[0]["asked"],
        onTurnStarted: (done) => (finished = done),
      });
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
    }
    await finished;
    const turn = core.db.$client
      .prepare(
        "select outcome, detail from activity where action = 'models.turn' order by rowid desc limit 1",
      )
      .get() as { outcome: string; detail: string } | undefined;
    const detail = turn
      ? (JSON.parse(turn.detail) as {
          answers?: number;
          tokens?: number;
        })
      : undefined;
    return {
      reply,
      failed,
      calls: [...calls],
      ms: Date.now() - startedAt,
      // Whether the model was asked at all, or one of the Assistant's own
      // sentences answered first.
      model: detail
        ? {
            answers: detail.answers ?? 0,
            tokens: detail.tokens ?? 0,
            // "failed" when no answer came back from the model's source.
            outcome: turn!.outcome,
          }
        : null,
    };
  }

  return { core, shown, setUp, ask };
}

async function devices(core: TestCore, token: string): Promise<Device[]> {
  return (await must(get(core, "/api/devices", { token }))).json<Device[]>();
}

async function addModel(
  core: TestCore,
  model: EvalModel,
  as: { token: string },
  fake: ReturnType<typeof fakeSources> | undefined,
) {
  const body =
    model.kind === "fake"
      ? {
          kind: "computer",
          address: "192.168.1.40",
          computer: "Office Mac",
          model: fake!.ollama.models[0]!.name,
        }
      : model.kind === "computer"
        ? {
            kind: "computer",
            address: model.address,
            computer: "Eval computer",
            model: model.model,
          }
        : { kind: model.kind, key: model.key, model: model.model };
  await must(post(core, "/api/models/sources", body, as));
  await vi.waitFor(
    () => {
      if (!core.models.info().sources[0]?.check) {
        throw new Error("The model hasn't been checked yet");
      }
    },
    { timeout: 120_000, interval: 250 },
  );
  const { check } = core.models.info().sources[0]!;
  if (check?.outcome === "failed") {
    throw new Error(
      `The model didn't answer its check: ${JSON.stringify(check.problem)}`,
    );
  }
}

async function must<T extends { statusCode: number; body: string }>(
  response: Promise<T>,
) {
  const answered = await response;
  if (answered.statusCode >= 300) {
    throw new Error(`${answered.statusCode}: ${answered.body}`);
  }
  return answered;
}
