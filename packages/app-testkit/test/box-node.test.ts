import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { answers } from "../../app-sdk/test/node-cases.js";
import { startBox } from "../src/box.js";

it("answers a bundle's crypto and Buffers as Node does", async () => {
  const box = await startBox({
    packageDir: fileURLToPath(new URL("box-app", import.meta.url)),
    entry: "node.ts",
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    expect(box.logs).toEqual([...answers(), "done"]);
  } finally {
    await box.close();
  }
});
