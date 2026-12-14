import { execFile as execFileCallback } from "node:child_process";
import { randomBytes } from "node:crypto";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";

import { createDockerClient, isNotFound } from "../src/docker.js";

const execFile = promisify(execFileCallback);

// Use the English and German samples that ship in the model archive, the two
// languages the service hears. The Wyoming client reads the WAV format from
// the file and sends its PCM in short chunks.
const transcribe = `
import asyncio
import sys
import wave

from wyoming.asr import Transcribe, Transcript
from wyoming.audio import AudioChunk, AudioStart, AudioStop
from wyoming.client import AsyncClient

async def main():
    async with AsyncClient.from_uri(sys.argv[1]) as client:
        with wave.open(sys.argv[2], "rb") as sample:
            rate = sample.getframerate()
            pcm = dict(rate=rate, width=sample.getsampwidth(), channels=sample.getnchannels())
            await client.write_event(Transcribe(language=sys.argv[3]).event())
            await client.write_event(AudioStart(**pcm).event())
            while audio := sample.readframes(rate // 10):
                await client.write_event(AudioChunk(audio=audio, **pcm).event())
            await client.write_event(AudioStop().event())
        event = await asyncio.wait_for(client.read_event(), timeout=20)
        if event is None or not Transcript.is_type(event.type):
            raise RuntimeError(f"Expected a transcript, got {event}")
        print(Transcript.from_event(event).text)

asyncio.run(main())
`;

it("starts the Parakeet service and transcribes speech without logging it", async () => {
  const docker = createDockerClient();
  await docker.ping();
  vi.stubEnv(
    "SANCTUM_STACK",
    `test-parakeet-${randomBytes(4).toString("hex")}`,
  );
  const { sanctumNetworkName } = await import("../src/core-container.js");
  const { parakeetData, parakeetModel, parakeetSpec, parakeetUrl } =
    await import("../src/services/parakeet.js");
  const { reconcileServiceContainer, serviceContainerName } =
    await import("../src/services/containers.js");
  const name = serviceContainerName("parakeet");
  const container = docker.getContainer(name);
  const removeIfPresent = async (remove: () => Promise<unknown>) => {
    try {
      await remove();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  };

  try {
    await reconcileServiceContainer({
      docker,
      service: "parakeet",
      spec: parakeetSpec({ cpus: availableParallelism() }),
      log: () => {},
    });
    await vi.waitFor(
      async () =>
        expect((await container.inspect()).State.Health?.Status).toBe(
          "healthy",
        ),
      { interval: 1_000, timeout: 600_000 },
    );

    const samples = [
      { language: "en", words: /ask not what your country can do for you/i },
      { language: "de", words: /alles hat ein ende, nur die wurst hat zwei/i },
    ];
    for (const { language, words } of samples) {
      const { stdout } = await execFile(
        "docker",
        [
          "exec",
          name,
          "/usr/src/.venv/bin/python3",
          "-c",
          transcribe,
          parakeetUrl,
          `/data/${parakeetModel}/test_wavs/${language}.wav`,
          language,
        ],
        { timeout: 30_000 },
      );
      expect(stdout).toMatch(words);
    }

    const logs = await execFile("docker", ["logs", name]);
    const output = logs.stdout + logs.stderr;
    for (const { words } of samples) expect(output).not.toMatch(words);
  } finally {
    vi.unstubAllEnvs();
    await removeIfPresent(() => container.remove({ force: true }));
    await Promise.all([
      removeIfPresent(() => docker.getVolume(parakeetData).remove()),
      removeIfPresent(() => docker.getNetwork(sanctumNetworkName).remove()),
    ]);
  }
}, 900_000);
