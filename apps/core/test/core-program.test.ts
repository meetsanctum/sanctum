import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

// The core as a program of its own, run as whoever starts it does.

function freePort() {
  return new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

describe("a core told to stop with its input", () => {
  it("stops cleanly once its input closes", async () => {
    const data = await mkdtemp(join(tmpdir(), "sanctum-"));
    const core = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: join(import.meta.dirname, ".."),
      env: {
        ...process.env,
        CORE_DATA_DIR: data,
        CORE_PORT: String(await freePort()),
        CORE_SPEAKER_PORT: "0",
        CORE_PLAIN_HTTP: "true",
        CORE_MANAGER_SOCKET: join(data, "manager.sock"),
        CORE_STOPS_WITH_INPUT: "true",
      },
      stdio: ["pipe", "pipe", "inherit"],
    });
    onTestFinished(async () => {
      core.kill("SIGKILL");
      await rm(data, { recursive: true, force: true });
    });
    const ended = new Promise<number | null>((resolve) =>
      core.once("exit", resolve),
    );
    let said = "";
    core.stdout.setEncoding("utf8").on("data", (chunk) => (said += chunk));
    await expect
      .poll(() => said, { timeout: 30_000, interval: 50 })
      .toContain("core: running");

    core.stdin.end();

    expect(await ended).toBe(0);
    expect(said).toContain("core: stopping (signal)");
  }, 60_000);
});
