import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { answers } from "../../app-sdk/test/node-cases.js";
import { startBox } from "../src/box.js";

// Its bundle alone takes seconds to build on a busy computer.
const limits = { timeout: 30_000 };

it("answers a bundle's crypto and Buffers as Node does", limits, async () => {
  const box = await startBox({
    packageDir: fileURLToPath(new URL("box-app", import.meta.url)),
    entry: "node.ts",
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    // Each line holds some of the answers.
    expect(box.logs.at(-1)).toBe("done");
    const answered = box.logs.slice(0, -1).flatMap((line) => JSON.parse(line));
    expect(answered).toEqual([...answers()]);
  } finally {
    await box.close();
  }
});
