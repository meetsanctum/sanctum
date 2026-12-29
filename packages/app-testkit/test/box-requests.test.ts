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

const home = { ...emptyHome(), device: async () => undefined as never };

it("follows each call across waits while others overlap it", async () => {
  const box = await startBox({
    packageDir,
    calls: home,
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
      sanctumBox.dateTimeOptions("en", {}),
      sanctumBox.formatDateTime("en", { timeZone: "UTC" }, 0),
    ];
    try { sanctumBox.query("SELECT 1", [], "all"); } catch (error) { made.push(error); }
    made.map((value) => value.constructor.constructor("return typeof process")());
  `) as string[];
  expect(reached).toHaveLength(11);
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

it("copies incoming bytes without calling a replacement constructor", async () => {
  const box = await startBox({ packageDir, calls: home });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    box.evaluate(`
      globalThis.intercepted = [];
      const OriginalBytes = Uint8Array;
      globalThis.Uint8Array = function (value) {
        intercepted.push(value);
        return new OriginalBytes(value);
      };
      Buffer.from("test");
    `);
    // A ping sends another incoming socket buffer through the same bridge.
    await box.core.beat();
    expect(box.evaluate("intercepted.length")).toBe(0);
  } finally {
    await box.close();
  }
});

it("formats dates across clock changes without native Intl", async () => {
  const box = await startBox({ packageDir, calls: home });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    const options: Intl.DateTimeFormatOptions = {
      timeZone: "Europe/Zurich",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    };
    for (const at of [
      "2026-03-29T00:59:00Z",
      "2026-03-29T01:00:00Z",
      "2026-10-25T00:59:00Z",
      "2026-10-25T01:00:00Z",
    ]) {
      const native = new Intl.DateTimeFormat("en-US", options);
      const formatted = box.evaluate(`
        (() => {
          const format = new Intl.DateTimeFormat("en-US", ${JSON.stringify(options)});
          const at = new Date(${JSON.stringify(at)});
          return JSON.stringify({ text: format.format(at), parts: format.formatToParts(at) });
        })()
      `) as string;
      expect(JSON.parse(formatted)).toEqual({
        text: native.format(new Date(at)),
        parts: native.formatToParts(new Date(at)),
      });
    }
    expect(
      box.evaluate("Intl.DateTimeFormat().resolvedOptions().timeZone"),
    ).toBe("UTC");
    expect(() =>
      box.evaluate('new Intl.DateTimeFormat("en-US", { timeZone: "invalid" })'),
    ).toThrow();
  } finally {
    await box.close();
  }
});

it("copies manifests and direct byte results with the original constructor", async () => {
  const box = await startBox({ packageDir });
  try {
    const intercepted = box.evaluate(`
      const OriginalBytes = Uint8Array;
      let intercepted = 0;
      globalThis.Uint8Array = function (value) {
        intercepted++;
        return new OriginalBytes(value);
      };
      sanctumBox.app();
      sanctumBox.encodeUtf8("test");
      sanctumBox.random(4);
      sanctumBox.sha256(new OriginalBytes(1));
      intercepted;
    `);
    expect(intercepted).toBe(0);
  } finally {
    await box.close();
  }
});

it("runs a running app's stop hook once with the shutdown reason", async () => {
  const box = await startBox({ packageDir, calls: home });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    const ended = box.stop(1_000);
    expect(box.logs).toEqual(["stop:shutdown"]);
    expect(await ended).toEqual({ code: 0, reason: "Stopped" });
    expect(box.logs).toEqual(["stop:shutdown", "stop:done"]);
    await box.stop(1_000);
    expect(box.logs).toEqual(["stop:shutdown", "stop:done"]);
  } finally {
    await box.close();
  }
});

it("ends at the stop event's deadline when the stop hook never settles", async () => {
  const box = await startBox({
    packageDir,
    calls: { ...home, settings: async () => ({ holdStop: true }) },
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    vi.useFakeTimers();
    let ended = false;
    const stopping = box.stop(50).then((result) => {
      ended = true;
      return result;
    });
    expect(box.logs).toEqual(["stop:shutdown"]);
    await vi.advanceTimersByTimeAsync(49);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
    expect(await stopping).toEqual({ code: 0, reason: "Stopped" });
    expect(box.logs).toEqual(["stop:shutdown"]);
  } finally {
    vi.useRealTimers();
    await box.close();
  }
});
