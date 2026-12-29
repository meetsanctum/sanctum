import { execFile as execFileCallback } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";

import {
  parakeetDownload,
  parakeetStartScript,
} from "../src/services/parakeet.js";

// The Parakeet container's start script, run with the host's Python against
// a local server in place of the model's repository: it keeps only the files
// whose SHA-256 is pinned.

const execFile = promisify(execFileCallback);
const model = "sanctum-example-model";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

/** The model's files, at their paths in the repository. */
const published: Record<string, string> = {
  "tokens.txt": "hello\n",
  "test_wavs/en.wav": "a sample",
};

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const pinned = Object.entries(published).map(([path, body]) => ({
  path,
  bytes: Buffer.byteLength(body),
  sha256: sha256(body),
}));

async function serve(files = published) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = (request.url ?? "").slice(1);
    requests.push(path);
    response.end(files[path]);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests };
}

const dataDir = () => mkdtemp(join(tmpdir(), "sanctum-parakeet-data-"));

async function start(
  url: string,
  files: typeof pinned,
  {
    data,
    space = 4_096,
    mismatchWait = 0,
  }: { data?: string; space?: number; mismatchWait?: number } = {},
) {
  data ??= await dataDir();
  const run = await execFile(
    "python3",
    [
      "-I",
      "-S",
      "-c",
      parakeetStartScript,
      "--data-dir",
      data,
      "--model",
      model,
    ],
    {
      cwd: data,
      env: {
        PATH: process.env.PATH,
        SANCTUM_MODEL_URL: url,
        SANCTUM_MODEL_FILES: JSON.stringify(files),
        SANCTUM_MODEL_SPACE_BYTES: String(space),
        SANCTUM_MODEL_MISMATCH_WAIT_S: String(mismatchWait),
      },
      timeout: 30_000,
    },
  ).then(
    ({ stderr }) => ({ code: 0, stderr }),
    (error: { code: number; stderr: string }) => error,
  );
  return { data, ...run };
}

/** The pinned files, with the last one changed as given. */
const pinnedWith = (change: Partial<(typeof pinned)[number]>) => [
  pinned[0]!,
  { ...pinned[1]!, ...change },
];

it("pins the model's files at one revision", () => {
  expect(parakeetDownload.url).toMatch(
    /^https:\/\/huggingface\.co\/csukuangfj\/sherpa-onnx-nemo-parakeet-tdt-0\.6b-v3-int8\/resolve\/[0-9a-f]{40}$/,
  );
  for (const file of parakeetDownload.files)
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  const bytes = parakeetDownload.files.reduce(
    (sum, file) => sum + file.bytes,
    0,
  );
  expect(parakeetDownload.spaceBytes).toBeGreaterThan(bytes);
});

it("keeps nothing when one file isn't the pinned one", async () => {
  const { url } = await serve();
  const expected = "0".repeat(64);

  const { code, stderr, data } = await start(
    url,
    pinnedWith({ sha256: expected }),
  );

  expect(code).toBe(1);
  expect(stderr).toContain(
    `${url}/test_wavs/en.wav isn't the pinned file: expected SHA-256 ${expected}, found ${sha256("a sample")}`,
  );
  expect(await readdir(data)).toEqual([".model-mismatch"]);
  expect(await readFile(join(data, ".model-mismatch"), "utf8")).toBe(url);
});

it("stops starts without a download for a while after a mismatch", async () => {
  const { url, requests } = await serve();
  const first = await start(url, pinnedWith({ sha256: "0".repeat(64) }));
  expect(requests).toHaveLength(2);

  const again = await start(url, pinned, {
    data: first.data,
    mismatchWait: 3_600,
  });

  expect(again.code).toBe(1);
  expect(again.stderr).toContain(
    "Waiting after a model file that wasn't the pinned one",
  );
  expect(requests).toHaveLength(2);

  // Once the wait is over, the next start downloads again.
  await start(url, pinned, { data: first.data });
  expect(requests).toHaveLength(4);
  expect(await readdir(first.data)).toContain(model);
});

it.each(["", "https://example.com/another-revision"])(
  "downloads despite a mismatch marker for %j",
  async (address) => {
    const { url, requests } = await serve();
    const data = await dataDir();
    await writeFile(join(data, ".model-mismatch"), address);

    const { stderr } = await start(url, pinned, { data, mismatchWait: 3_600 });

    expect(requests).toHaveLength(2);
    expect(await readdir(data)).toContain(model);
    expect(stderr).toContain("No module named wyoming_faster_whisper");
  },
);

it("retries a short download without waiting after a mismatch", async () => {
  const files = { ...published, "test_wavs/en.wav": "a" };
  const { url, requests } = await serve(files);

  const { code, stderr, data } = await start(url, pinned);

  expect(code).toBe(1);
  expect(stderr).toContain(
    `${url}/test_wavs/en.wav download ended after 1 of ${pinned[1]!.bytes} bytes`,
  );
  expect(await readdir(data)).toEqual([]);

  files["test_wavs/en.wav"] = published["test_wavs/en.wav"]!;
  const again = await start(url, pinned, { data, mismatchWait: 3_600 });

  expect(requests).toHaveLength(4);
  expect(await readdir(data)).toEqual([model]);
  expect(again.stderr).toContain("No module named wyoming_faster_whisper");
});

it("rejects an oversized file", async () => {
  const { url } = await serve();
  const bytes = pinned[1]!.bytes - 1;

  const { code, stderr, data } = await start(url, pinnedWith({ bytes }));

  expect(code).toBe(1);
  expect(stderr).toContain(`${url}/test_wavs/en.wav exceeds ${bytes} bytes`);
  expect(await readdir(data)).toEqual([".model-mismatch"]);
});

it("waits for enough disk space before fetching the model", async () => {
  const { url, requests } = await serve();
  const { code, stderr, data } = await start(url, pinned, {
    space: Number.MAX_SAFE_INTEGER,
  });

  expect(code).toBe(1);
  expect(stderr).toContain("Not enough disk space to download");
  expect(requests).toEqual([]);
  expect(await readdir(data)).toEqual([]);
});

it("puts the pinned files into place, then starts the server", async () => {
  const { url } = await serve();

  const { code, stderr, data } = await start(url, pinned);

  expect(await readdir(data)).toEqual([model]);
  for (const [path, body] of Object.entries(published))
    expect(await readFile(join(data, model, path), "utf8")).toBe(body);
  // The host has no Wyoming server: the script got as far as starting it.
  expect(code).not.toBe(0);
  expect(stderr).toContain("No module named wyoming_faster_whisper");
});

it("leaves a model already in place alone", async () => {
  const { url, requests } = await serve();
  const data = await dataDir();
  await mkdir(join(data, model));

  const { stderr } = await start(url, pinned, { data });

  expect(requests).toEqual([]);
  expect(stderr).toContain("No module named wyoming_faster_whisper");
});
