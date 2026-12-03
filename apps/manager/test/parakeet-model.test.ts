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
  parakeetArchive,
  parakeetStartScript,
} from "../src/services/parakeet.js";

// The Parakeet container's start script, run with the host's Python against
// a local server in place of the model's release: it unpacks only the
// archive whose SHA-256 is pinned.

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

async function serve(body: Buffer) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    response.end(body);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/${model}.tar.bz2`, requests };
}

/** A model archive as the release packs it: one folder named for the model. */
async function modelArchive() {
  const source = await mkdtemp(join(tmpdir(), "sanctum-parakeet-archive-"));
  await mkdir(join(source, model));
  await writeFile(join(source, model, "tokens.txt"), "hello\n");
  const archive = join(source, "model.tar.bz2");
  await execFile("tar", ["-cjf", archive, "-C", source, model]);
  return readFile(archive);
}

const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

const dataDir = () => mkdtemp(join(tmpdir(), "sanctum-parakeet-data-"));

async function start(
  url: string,
  expected: string,
  bytes: number,
  {
    data,
    unpackedSpace = 4_096,
    mismatchWait = 0,
  }: { data?: string; unpackedSpace?: number; mismatchWait?: number } = {},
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
        SANCTUM_MODEL_SHA256: expected,
        SANCTUM_MODEL_ARCHIVE_BYTES: String(bytes),
        SANCTUM_MODEL_UNPACKED_SPACE_BYTES: String(unpackedSpace),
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

it("pins the model's archive", () => {
  expect(parakeetArchive.url).toMatch(
    /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/asr-models\/sherpa-onnx-nemo-parakeet-tdt-0\.6b-v3-int8\.tar\.bz2$/,
  );
  expect(parakeetArchive.sha256).toMatch(/^[0-9a-f]{64}$/);
});

it("unpacks nothing from an archive that isn't the pinned one", async () => {
  const archive = await modelArchive();
  const { url } = await serve(archive);
  const expected = "0".repeat(64);

  const { code, stderr, data } = await start(url, expected, archive.length);

  expect(code).toBe(1);
  expect(stderr).toContain(
    `The model archive isn't the pinned one: expected SHA-256 ${expected}, found ${sha256(archive)}`,
  );
  expect(await readdir(data)).toEqual([".model-mismatch"]);
});

it("stops starts without a download for a while after a mismatch", async () => {
  const archive = await modelArchive();
  const { url, requests } = await serve(archive);
  const first = await start(url, "0".repeat(64), archive.length);
  expect(requests).toHaveLength(1);

  const again = await start(url, sha256(archive), archive.length, {
    data: first.data,
    mismatchWait: 3_600,
  });

  expect(again.code).toBe(1);
  expect(again.stderr).toContain(
    "Waiting after a model archive that wasn't the pinned one",
  );
  expect(requests).toHaveLength(1);

  // Once the wait is over, the next start downloads again.
  await start(url, sha256(archive), archive.length, { data: first.data });
  expect(requests).toHaveLength(2);
  expect(await readdir(first.data)).toContain(model);
});

it("rejects an oversized download before unpacking", async () => {
  const archive = await modelArchive();
  const { url } = await serve(archive);
  const bytes = archive.length - 1;

  const { code, stderr, data } = await start(url, sha256(archive), bytes);

  expect(code).toBe(1);
  expect(stderr).toContain(`The model archive exceeds ${bytes} bytes`);
  expect(await readdir(data)).toEqual([".model-mismatch"]);
});

it("waits for enough disk space before fetching the archive", async () => {
  const { url, requests } = await serve(Buffer.from("not an archive"));
  const { code, stderr, data } = await start(url, "0".repeat(64), 1, {
    unpackedSpace: Number.MAX_SAFE_INTEGER,
  });

  expect(code).toBe(1);
  expect(stderr).toContain("Not enough disk space to download and unpack");
  expect(requests).toEqual([]);
  expect(await readdir(data)).toEqual([]);
});

it("unpacks the pinned archive into place, then starts the server", async () => {
  const archive = await modelArchive();
  const { url } = await serve(archive);

  const { code, stderr, data } = await start(
    url,
    sha256(archive),
    archive.length,
  );

  expect(await readdir(data)).toEqual([model]);
  expect(await readFile(join(data, model, "tokens.txt"), "utf8")).toBe(
    "hello\n",
  );
  // The host has no Wyoming server: the script got as far as starting it.
  expect(code).not.toBe(0);
  expect(stderr).toContain("No module named wyoming_faster_whisper");
});

it("leaves a model already in place alone", async () => {
  const { url, requests } = await serve(Buffer.from("not an archive"));
  const data = await dataDir();
  await mkdir(join(data, model));

  const { stderr } = await start(url, "0".repeat(64), 1, { data });

  expect(requests).toEqual([]);
  expect(stderr).toContain("No module named wyoming_faster_whisper");
});
