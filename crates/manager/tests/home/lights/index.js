import {
  defineAction,
  defineApp,
  light as lightKind,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

// A driver whose lights are pretend ones, for a whole home in a test. It keeps
// when it was last told a command, says which run of it answers, and fails when
// asked.

const keys = ["one", "two"];
const states = new Map(keys.map((key) => [key, { on: false }]));
const run = Math.random();
let toldAt = null;

const report = (ctx, key) =>
  ctx.devices.report({
    key,
    availability: "online",
    states: { light: states.get(key) },
  });

const told = defineAction({
  id: "example.told",
  title: "Which run this is, and when its lights were last told anything",
  tier: "read",
  input: z.object({}),
  output: z.object({ run: z.number(), at: z.number().nullable() }),
  run: async () => ({ run, at: toldAt }),
});

const fail = defineAction({
  id: "example.fail",
  title: "Fail in one of the ways an app can",
  tier: "write",
  input: z.object({ how: z.enum(["throw", "fill"]) }),
  output: z.object({}),
  async run(_, { how }) {
    // After the answer, so that it is the app that fails and not the call.
    setTimeout(() => {
      if (how === "throw") throw new Error("On purpose");
      const held = [];
      // Four times the memory it may have, should nothing stop it.
      for (let n = 0; n < 64; n++) held.push(new Uint8Array(8 << 20).fill(1));
    }, 10);
    return {};
  },
});

export default defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "1.0.0",
  core: "^2.0.0",
  permissions: [
    { id: "devices.register", reason: "To bring its lights.", needed: true },
  ],
  actions: [told, fail],
  events: [],
  async start(ctx) {
    for (const key of keys) {
      await ctx.devices.register({
        key,
        name: `Light ${key}`,
        manufacturer: "Sanctum",
        model: "Example",
        type: "light",
        capabilities: [
          { id: "light", kind: "light", features: { brightness: true } },
        ],
      });
      await report(ctx, key);
    }
  },
  driver: {
    async command(ctx, { key, command }) {
      toldAt = Date.now();
      states.set(key, { ...states.get(key), ...lightKind.desired(command) });
      await report(ctx, key);
    },
  },
});
