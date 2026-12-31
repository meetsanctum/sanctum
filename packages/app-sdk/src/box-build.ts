import type { Plugin } from "esbuild";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { packageEntry } from "./package.js";

// `sanctum-app box`, run in an app's package after its build: the app, the SDK
// and their libraries as one file a box's engine runs, dist/box.js.

export const boxFile = join("dist", "box.js");

// A module of this folder, compiled or, in tests, its source.
const sibling = (name: string) => {
  const built = fileURLToPath(new URL(`./${name}.js`, import.meta.url));
  return existsSync(built) ? built : built.replace(/js$/, "ts");
};

// What a box's bundle gets in place of each module of Node's.
const replacements: Record<string, string> = {
  assert: "box-node-assert",
  buffer: "box-node-buffer",
  crypto: "box-node-crypto",
  events: "box-node-events",
  http: "box-node-http",
  net: "box-node-net",
  stream: "box-node-stream",
  "stream/web": "box-node-stream-web",
  "timers/promises": "box-node-timers-promises",
  util: "box-node-util",
};

const builtins = new Set(builtinModules);

const nodeReplacements = (packageDir: string): Plugin => ({
  name: "box",
  setup(build) {
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      const name = path.replace(/^node:/, "");
      if (name === path && !builtins.has(name)) return;
      const replacement = replacements[name];
      if (replacement) return { path: sibling(replacement) };
      return {
        errors: [
          {
            text: `${relative(packageDir, importer)} imports ${path}, which a box has no replacement for`,
          },
        ],
      };
    });
  },
});

// Files of libraries that a box can't run, by how their path ends, and what it
// gets for each.
const insteadOf: { file: RegExp; contents: string }[] = [
  {
    file: /[\\/]fast-srp-hap[\\/]jsbn[\\/]jsbn\.js$/,
    contents: `module.exports = require(${JSON.stringify(sibling("box-big-integer"))}).BigInteger;`,
  },
  // Null is what the library itself has where there are no files.
  {
    file: /[\\/]protobufjs[\\/]src[\\/]util[\\/]fs\.js$/,
    contents: "module.exports = null;",
  },
];

const replaceFiles: Plugin = {
  name: "files",
  setup(build) {
    for (const { file, contents } of insteadOf) {
      build.onLoad({ filter: file }, ({ path }) => ({
        contents,
        resolveDir: dirname(path),
      }));
    }
  },
};

// esbuild keeps all of a namespace that a module hands on, as zod's `z` is, 64
// languages of error messages included. Imported as the module's own namespace,
// which holds the same, only what is used stays.
const shakeZod: Plugin = {
  name: "zod",
  setup(build) {
    build.onLoad({ filter: /\.[jt]s$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const named = 'import { z } from "zod";';
      if (!source.includes(named)) return;
      return {
        contents: source.replaceAll(named, 'import * as z from "zod";'),
        loader: path.endsWith("ts") ? "ts" : "js",
      };
    });
  },
};

/** Writes the bundle of the built app in `packageDir`, and says how big it is. */
export async function buildBox(
  packageDir: string,
  /** The app's module and the bundle's file, where not the package's own. */
  options: { entry?: string; outfile?: string } = {},
) {
  // Only building needs the bundler and the parser, so only building loads them.
  const { build, transform } = await import("esbuild");
  const { liftForOfHeads } = await import("./box-for-of.js");
  const root = realpathSync(packageDir);
  const name =
    options.entry ??
    packageEntry(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
  const entry = resolve(root, name);
  if (!existsSync(entry)) throw new Error(`No ${name}: build the app first`);
  const file = options.outfile ?? join(root, boxFile);
  // ES2023 is what QuickJS-ng runs.
  const target = "es2023";
  const bundled = await build({
    stdin: {
      contents: [
        `import ${JSON.stringify(sibling("box-globals"))};`,
        `import { runBox } from ${JSON.stringify(sibling("box"))};`,
        `runBox(() => import(${JSON.stringify(entry)}));`,
      ].join("\n"),
      resolveDir: root,
      sourcefile: "box-entry.js",
    },
    write: false,
    bundle: true,
    minify: true,
    format: "iife",
    platform: "neutral",
    mainFields: ["module", "main"],
    // esbuild itself takes a library's build for `import` or for `require`, as
    // each asks for it: named here, one would count for both.
    conditions: [],
    // The engine's own waits don't go through `then`, where the call in
    // progress is followed, so they are compiled to promises.
    target,
    supported: {
      "async-await": false,
      "async-generator": false,
      "for-await": false,
    },
    // The one thing of `process` that libraries use.
    define: { "process.nextTick": "queueMicrotask" },
    logLevel: "silent",
    plugins: [nodeReplacements(root), replaceFiles, shakeZod],
  });
  const { code } = await transform(
    liftForOfHeads(bundled.outputFiles[0]!.text),
    { minify: true, target },
  );
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, code);
  return { file, bytes: Buffer.byteLength(code) };
}
