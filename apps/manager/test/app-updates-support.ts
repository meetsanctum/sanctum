import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, vi } from "vitest";

import { createAppUpdates } from "../src/apps/updates.js";
import { createOperations } from "../src/operations.js";

vi.mock("../src/durable.js", async (original) => ({
  ...(await original<typeof import("../src/durable.js")>()),
  syncFileSystem: async () => {},
}));

export const app = "test.app";
export const request = {
  id: "update-1",
  from: { version: "1.0.0", folder: "1.0.0+aaa" },
  to: { version: "2.0.0", folder: "2.0.0+bbb" },
  file: "app.db",
};

export let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "sanctum-updates-"));
});

export function setup(
  options: {
    hasImage?: boolean;
    hasPackage?: () => Promise<boolean>;
    run?: (request: { operation: string; name: string }) => Promise<void>;
  } = {},
) {
  const said: string[] = [];
  const start = async () => {
    const operations = createOperations();
    const updates = createAppUpdates({
      dataDir,
      operations,
      apps: {
        stop: async (id: string) => {
          said.push(`stop ${id}`);
          return { app: id, state: "stopped" };
        },
        onItsImage: (
          _id: string,
          work: (release: () => Promise<void>) => unknown,
        ) => work(async () => undefined),
      } as never,
      images: {
        has: async () => options.hasImage ?? true,
        ensure: async () => "the-volume",
        remove: async (id: string) => void said.push(`remove image ${id}`),
      } as never,
      maintenance: {
        run: async (
          _id: string,
          _volume: string,
          each: { operation: string; name: string; file: string },
        ) => {
          said.push(`${each.operation} ${each.file} ${each.name}`);
          await options.run?.(each);
          return { bytes: 1 };
        },
      } as never,
      hasPackage: async () => (await options.hasPackage?.()) ?? true,
      log: () => undefined,
    });
    await updates.load();
    return { operations, updates };
  };
  return { said, start };
}
