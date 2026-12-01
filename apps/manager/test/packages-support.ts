import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi, type Mock } from "vitest";

import { createPackages, type PackagesState } from "../src/update/packages.js";
import { archiveOf, FakeDocker, type ArchivedFile } from "./fake-docker.js";

const shippedAt = "/app/catalog/official/.";
export const reader = "sanctum-packages-reader";
export const writer = "sanctum-packages-writer";
let builds = 0;

// An app as the core's image ships it, under the folder it's built in.
export function app(
  folder: string,
  id: string,
  version: string,
  code = "export default {}",
): Record<string, ArchivedFile> {
  return {
    [`${folder}/sanctum-app.json`]: JSON.stringify({ id, version }),
    [`${folder}/dist/index.js`]: code,
    [`${folder}/node_modules/zod`]: { link: ".pnpm/zod@4/node_modules/zod" },
  };
}

function setup() {
  const docker = new FakeDocker();
  const log: Mock<(message: string) => void> = vi.fn();
  // A core image that ships these files, or nothing, as a stack's does.
  const image = (files?: Record<string, ArchivedFile>) => {
    builds += 1;
    const id = docker.load(`sanctum-core:${builds}`, {
      title: "sanctum-core",
      version: `${builds}`,
    });
    if (files) {
      docker.imageArchives.set(id, new Map([[shippedAt, archiveOf(files)]]));
    }
    return id;
  };
  return { docker, log, image };
}

export async function started() {
  const { docker, log, image } = setup();
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-packages-"));
  docker.volumeFolders.set("sanctum-manager-data", dataDir);
  const packages = createPackages({ docker, dataDir, log });
  const root = join(dataDir, "packages");
  return {
    dataDir,
    docker,
    image,
    log,
    packages,
    root,
    state: async () =>
      JSON.parse(
        await readFile(join(dataDir, "packages.json"), "utf8"),
      ) as PackagesState,
    folders: async (id: string) =>
      (await readdir(join(root, id)).catch(() => [])).sort(),
    created: () =>
      docker.events.filter((event) => event.startsWith(`create ${reader}`))
        .length,
  };
}
