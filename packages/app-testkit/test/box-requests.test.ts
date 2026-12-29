import { buildBox } from "@meetsanctum/app-sdk/box-build";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { emptyHome, startBox } from "../src/box.js";

const packageDir = fileURLToPath(new URL("./box-app", import.meta.url));
const output = `${packageDir}/dist`;

// A build takes a second, and many times that on a runner busy with every
// package's tests.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await buildBox(packageDir);
});
afterAll(async () => {
  await rm(output, { recursive: true, force: true });
});

const steps = [
  "await",
  "then",
  "thenable",
  "all",
  "all-then",
  "returned-by-then",
  "returned-by-async",
  "resolved-with",
  "for-await-1",
  "for-await-2",
  "for-of-await",
  "timer",
  "microtask",
  "finally",
  "catch",
  "transaction",
];

it("follows each call across waits while others overlap it", async () => {
  const box = await startBox({
    packageDir,
    calls: { ...emptyHome(), device: async () => undefined as never },
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    const start = box.core.requests.find((each) => each.method === "follow");
    const deliver = (id: string) =>
      box.core.issue({
        kind: "event",
        event: { name: "device.changed", device: { id } } as never,
      });
    const calls = {
      first: deliver("first"),
      second: deliver("second"),
    };
    expect(await calls.first.answer).toEqual({ ok: true });
    expect(await calls.second.answer).toEqual({ ok: true });
    await vi.waitFor(() =>
      expect(
        box.core.requests.some((each) => each.params[0] === "start:timer"),
      ).toBe(true),
    );

    const made = box.core.requests
      .filter((each) => each.method === "device")
      .map(({ call, params }) => `${String(params[0])} by ${call}`);
    expect(made.sort()).toEqual(
      [
        ...steps.map((step) => `first:${step} by ${calls.first.id}`),
        ...steps.map((step) => `second:${step} by ${calls.second.id}`),
        `start:timer by ${start!.call}`,
      ].sort(),
    );
    expect(box.core.refused).toEqual([]);
  } finally {
    await box.close();
  }
});

it("gives the box nothing of Node's", async () => {
  const box = await startBox({ packageDir });
  // Whatever a call hands over leads back only to the box's own globals.
  const reached = box.evaluate(`
    const made = [
      sanctumBox, sanctumBox.random, sanctumBox.random(4), sanctumBox.app(),
      sanctumBox.app().manifest, sanctumBox.encodeUtf8("a"),
      sanctumBox.sha256(new Uint8Array(1)), sanctumBox.parseUrl("http://a/"),
    ];
    try { sanctumBox.query("SELECT 1", [], "all"); } catch (error) { made.push(error); }
    made.map((value) => value.constructor.constructor("return typeof process")());
  `) as string[];
  expect(reached).toHaveLength(9);
  expect(new Set(reached)).toEqual(new Set(["undefined"]));
  const present = box.evaluate(`
    ["process", "require", "module", "Buffer", "setTimeout", "setImmediate",
     "fetch", "URL", "TextEncoder", "console", "Intl", "WebAssembly"]
      .filter((name) => name in globalThis)
  `);
  expect([...(present as string[])]).toEqual([]);
  expect(readFileSync(`${output}/box.js`, "utf8")).not.toMatch(
    /\brequire\(|["']node:/,
  );
  await box.close();
});
