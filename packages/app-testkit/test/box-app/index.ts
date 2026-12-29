import { defineApp, type AppContext } from "@meetsanctum/app-sdk";

// An app whose event handler waits in every way there is, then calls the core
// with the context its start was given. Each call to the core names the call
// it was made for, so the test sees which delivery each one was followed to.

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// Like a database query of Drizzle's: it does its work when `then` is called.
const lazy = (ctx: AppContext, label: string) => ({
  then(done: (value: unknown) => void, failed: (error: unknown) => void) {
    ctx.devices.state(label).then(done, failed);
  },
});

async function* two() {
  await wait(1);
  yield 1;
  yield 2;
}

let holdStop = false;
let late: ReturnType<typeof setTimeout> | undefined;

export default defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "1.0.0",
  core: "^2.0.0",
  permissions: [],
  actions: [],
  events: [],
  async start(ctx) {
    holdStop = (await ctx.settings.get()).holdStop === true;
    await ctx.events.on("device.changed", async ({ device }) => {
      const mine = (step: string) => ctx.devices.state(`${device.id}:${step}`);
      // The two deliveries wake in turn, so they overlap at every step.
      const pause = () => wait(device.id === "first" ? 8 : 5);
      await pause();
      await mine("await");
      await pause().then(() => mine("then"));
      await lazy(ctx, `${device.id}:thenable`);
      await Promise.all([
        lazy(ctx, `${device.id}:all`),
        pause().then(() => mine("all-then")),
      ]);
      await pause().then(() => lazy(ctx, `${device.id}:returned-by-then`));
      await (async () => {
        await pause();
        return lazy(ctx, `${device.id}:returned-by-async`);
      })();
      await new Promise((done) =>
        done(lazy(ctx, `${device.id}:resolved-with`)),
      );
      for await (const step of two()) await mine(`for-await-${step}`);
      for (const step of await pause().then(() => ["for-of-await"]))
        await mine(step);
      await new Promise<void>((done) =>
        setTimeout(() => {
          void mine("timer").then(() => done());
        }, 3),
      );
      await new Promise<void>((done) =>
        queueMicrotask(() => {
          void mine("microtask").then(() => done());
        }),
      );
      await pause().finally(() => mine("finally"));
      try {
        await pause();
        throw new Error("Caught after a wait");
      } catch {
        await mine("catch");
      }
      await ctx.storage.db.transaction(async (tx) => {
        await tx.run("SELECT 1");
        await pause();
        await tx.run("SELECT 1");
      });
      await mine("transaction");
    });
    // Set up outside any delivery, so it stays the start's.
    late = setTimeout(() => void ctx.devices.state("start:timer"), 20);
  },
  async stop(_ctx, { reason }) {
    // A stopped app's calls to the core are refused.
    clearTimeout(late);
    console.log(`stop:${reason}`);
    if (holdStop) await new Promise<void>(() => undefined);
    else await wait(10);
    console.log("stop:done");
  },
});
