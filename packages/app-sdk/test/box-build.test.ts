import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { buildBox } from "../src/box-build.js";
import { liftForOfHeads } from "../src/box-for-of.js";

// A built app's package of one module.
async function appOf(source: string) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "sanctum-box-")));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ type: "module", exports: "./index.js" }),
  );
  await writeFile(join(dir, "index.js"), source);
  return dir;
}

// A build takes a second, and many times that on a runner busy with every
// package's tests.
describe("the box's bundle", { timeout: 30_000 }, () => {
  it("fails on a module of Node's without a replacement, naming both", async () => {
    const dir = await appOf(
      'import { readFileSync } from "node:fs"; export default readFileSync;',
    );
    await expect(buildBox(dir)).rejects.toThrow(
      "index.js imports node:fs, which a box has no replacement for",
    );
  });

  it("has no wait left in the head of a for…of loop", async () => {
    const dir = await appOf(
      "export default async (list) => { for (const each of await list()) await each(); };",
    );
    const { file, bytes } = await buildBox(dir);
    const bundle = await readFile(file, "utf8");
    expect(Buffer.byteLength(bundle)).toBe(bytes);
    // It hands back what it was given where there is nothing to move.
    expect(liftForOfHeads(bundle)).toBe(bundle);
  });
});

describe("moving a for…of head's wait", () => {
  const source = `
    const seen = [];
    outer: inner: for (const a of yield 1) {
      for (const b of (yield 2).concat(a)) {
        if (b === a) continue inner;
        seen.push(b);
      }
      if (a > 5) break outer;
    }
    if (seen.length) for (const c of [...(yield 3)]) seen.push(c);
    return seen;
  `;

  const run = (body: string) => {
    const steps = new Function(`return function* () { ${body} }`)()();
    let step = steps.next();
    while (!step.done) step = steps.next([step.value, step.value * 4]);
    return step.value;
  };

  it("keeps labels, order and result", () => {
    const moved = liftForOfHeads(`function* f() { ${source} }`);
    const body = moved.slice(moved.indexOf("{") + 1, moved.lastIndexOf("}"));
    expect(moved).not.toMatch(/ of [^)]*yield/);
    expect(run(body)).toEqual(run(source));
    expect(run(source)).not.toEqual([]);
  });
});
