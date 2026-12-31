import { startBox } from "@meetsanctum/app-testkit/box";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { largeNumbers } from "./large-numbers.js";

// The bundle holds each library's build for `require` or for `import`, as it is
// asked for: with the wrong one of `long`, protobufjs reads these as doubles
// and the last digits are lost.
it("reads a message's 64-bit numbers in a bundle as Node does", async () => {
  const box = await startBox({
    packageDir: fileURLToPath(new URL("..", import.meta.url)),
    entry: "test/large-numbers.ts",
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    const read = JSON.parse(box.logs[0]!) as unknown[];
    expect(read).toEqual(largeNumbers());
    expect(read).toMatchObject(
      ["9007199254740993", "6842456304446590447", "18446744073709551615"].map(
        (uniqueIdentifier) => ({
          ".setStateMessage": { nowPlayingInfo: { uniqueIdentifier } },
        }),
      ),
    );
  } finally {
    await box.close();
  }
}, 30_000);
