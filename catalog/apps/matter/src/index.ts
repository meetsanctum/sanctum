import { defineApp, serviceLanPermission } from "@meetsanctum/app-sdk";
import { createDriver, type Options } from "./driver.js";
import { words } from "./words.js";

export function createMatterApp(options: Options = {}) {
  let driver: ReturnType<typeof createDriver> | undefined;
  function running() {
    if (!driver) throw new Error("The Matter app is not running");
    return driver;
  }
  return defineApp({
    id: "sanctum.matter",
    name: words("name"),
    version: "0.1.0",
    core: "^2.1.0",
    summary: words("summary"),
    icon: { glyph: "zap", color: "graphite" },
    permissions: [
      { id: "devices.register", needed: true, reason: words("devices") },
      { id: "services:matter-server", needed: true, reason: words("service") },
      ...(["udp", "ipv6", "multicast"] as const).map((scope) => ({
        id: serviceLanPermission("matter-server", scope),
        needed: true,
        reason: words(scope),
      })),
    ],
    migrations: "migrations",
    actions: [],
    events: [],
    async start(ctx) {
      const started = createDriver(ctx, options);
      driver = started;
      try {
        await started.start();
      } catch (error) {
        driver = undefined;
        await started.stop();
        throw error;
      }
    },
    async resume() {
      await driver?.resume();
    },
    async stop() {
      await driver?.stop();
      driver = undefined;
    },
    driver: {
      command(_ctx, command) {
        return running().command(command);
      },
      add(_ctx, add) {
        return running().add(add);
      },
      cancelAdd(_ctx, cancel) {
        return running().cancelAdd(cancel);
      },
      remove(_ctx, remove) {
        return running().remove(remove);
      },
      questions: {
        code: {
          kind: "secret",
          label: words("label"),
          help: words("help"),
          refusals: { wrong: words("wrong") },
        },
      },
      addLater: ["code"],
      addHelp: words("addHelp"),
      refusals: {
        changed: words("changed"),
        failed: words("failed"),
        busy: words("busy"),
        unsupported: words("unsupported"),
        secure: words("secure"),
      },
    },
  });
}
export default createMatterApp();
