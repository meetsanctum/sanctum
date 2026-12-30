// Bundles a catalog app's own tests for a box: they run against the app's
// source as the app starts, in the engine and on the database it gets there.

import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildBox } from "../../../../packages/app-sdk/dist/box-build.js";

const sdk = new URL(
  "../../../../packages/app-sdk/package.json",
  import.meta.url,
);
const { build } = createRequire(sdk)("esbuild");
const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const testkit = here("../../../../packages/app-testkit/package.json");
const vitest = createRequire(testkit).resolve("vitest/package.json");

const replacements = {
  vitest: here("vitest.mjs"),
  "@meetsanctum/app-testkit": here("storage.mjs"),
};
// Only what finds the migrations, which the box has applied, asks Node.
const nodeModules = {
  "node:url": "export const fileURLToPath = String;",
  "node:path": "export const resolve = () => '';",
};

/** An app's tests but those of its pages, and those of its box. */
async function testsOf(packageDir) {
  const folder = join(packageDir, "test");
  const files = await readdir(folder, { recursive: true });
  return files
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".test.ts"))
    .filter((file) => !file.startsWith("ui/") && file !== "box.test.ts")
    .sort();
}

/**
 * One bundle with every test file. A box runs the one `globalThis.testFile`
 * names, so each file has modules of its own, as in Vitest.
 */
export async function bundleTests(packageDir) {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "box-tests-"));
  const files = await testsOf(packageDir);
  const tests = join(folder, "tests.js");
  const load = files.map(
    (file) => `${JSON.stringify(file)}: () => require("./test/${file}"),`,
  );
  try {
    await build({
      stdin: {
        contents: `
          import app from "./src/index.ts";
          import { run } from "vitest";
          const files = { ${load.join("\n")} };
          const { testFile } = globalThis;
          files[testFile]();
          export default { ...app, start: () => void run((line) => console.log(line)) };`,
        resolveDir: packageDir,
      },
      outfile: tests,
      bundle: true,
      format: "esm",
      target: "es2023",
      platform: "neutral",
      define: { "import.meta.url": '"file:///"', "import.meta.dirname": '""' },
      plugins: [
        {
          name: "tests",
          setup(build) {
            // The bundle has the box's calls once, for the SDK and for these.
            build.onResolve({ filter: /box-host\.js$/ }, ({ path }) => ({
              path: here(path),
              external: true,
            }));
            build.onResolve({ filter: /^[^./]/ }, async (asked) => {
              const { path, kind, pluginData } = asked;
              if (pluginData === "resolved") return;
              if (nodeModules[path]) return { path, namespace: "node" };
              // The box's own replacements for the rest of Node's.
              if (path.startsWith("node:")) return { path, external: true };
              if (replacements[path]) return { path: replacements[path] };
              // Vitest's parts are found from it, and go with the tests.
              const isVitests =
                path.startsWith("@vitest/") ||
                asked.importer.includes("@vitest");
              const isOwn = asked.importer === replacements.vitest;
              const found = await build.resolve(path, {
                kind,
                resolveDir: isOwn ? dirname(vitest) : asked.resolveDir,
                pluginData: "resolved",
              });
              // The app's libraries are bundled with the SDK's, once.
              return isVitests ? found : { ...found, external: true };
            });
            build.onLoad({ filter: /.*/, namespace: "node" }, ({ path }) => ({
              contents: nodeModules[path],
            }));
          },
        },
      ],
      logLevel: "silent",
    });
    const outfile = join(folder, "box.js");
    await buildBox(packageDir, { entry: tests, outfile });
    return { bundle: await readFile(outfile, "utf8"), files };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
