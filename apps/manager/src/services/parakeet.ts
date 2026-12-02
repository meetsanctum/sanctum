import type { ServiceSpec } from "./containers.js";
import { stacked } from "../stack.js";

// Parakeet on the host, which turns open speech into words: what someone
// says to a smart speaker that Speech-to-Phrase doesn't know. It runs in the
// Wyoming server for Whisper, which also runs NVIDIA's Parakeet TDT 0.6B v3
// through sherpa-onnx. That model hears English and German, and on a Pi 4 it
// was faster and more accurate than Whisper base. It speaks Wyoming over TCP and
// keeps the model in a data volume of its own, downloading it the first time
// it starts.
//
// Only the core reaches it, on the `sanctum` network, over which it
// downloads the model too. It decodes on every core but one, so the core
// and the drivers keep one while it works.

export const parakeetImage = "rhasspy/wyoming-whisper:3.9.1";
const port = 10300;
const python = "/usr/src/.venv/bin/python3";
export const parakeetUrl = `tcp://${stacked("sanctum-parakeet")}:${port}`;
export const parakeetData = stacked("sanctum-parakeet-data");
export const parakeetModel = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";

/** What it holds with the model loaded: 1.13 GB on a Pi 4, and some room. */
export const parakeetMemoryMb = 1_400;

/** Every core but one. */
const parakeetCpus = (hostCpus: number) => Math.max(1, hostCpus - 1);

// The model downloader uses tarfile's default extraction policy. Constrain
// it to data files and keep utterances out of the server's INFO logs.
const startWyoming = `
import logging
import runpy
import tarfile

tarfile.TarFile.extraction_filter = staticmethod(tarfile.data_filter)
logging.getLogger("wyoming_faster_whisper.dispatch_handler").setLevel(logging.WARNING)
runpy.run_module("wyoming_faster_whisper", run_name="__main__", alter_sys=True)
`;

export function parakeetSpec(host: { cpus: number }): ServiceSpec {
  const cpus = parakeetCpus(host.cpus);
  return {
    image: parakeetImage,
    entrypoint: [python, "-c", startWyoming],
    env: ["TMPDIR=/tmp"],
    cmd: [
      "--uri",
      `tcp://0.0.0.0:${port}`,
      "--data-dir",
      "/data",
      "--stt-library",
      "sherpa",
      "--model",
      parakeetModel,
      "--cpu-threads",
      String(cpus),
    ],
    volumes: [{ name: parakeetData, target: "/data" }],
    // The batch recognizer writes a temporary WAV for each recording.
    tmpfs: { "/tmp": "size=16m" },
    cpus,
    // The image's own check, which asks the server to describe itself, run
    // every second while it starts, so open speech is ready as soon as it
    // is. The first start downloads the model, about 640 MB.
    healthcheck: {
      Test: ["CMD", python, "-m", "wyoming_faster_whisper.health_check"],
      Interval: 30_000_000_000,
      Timeout: 20_000_000_000,
      Retries: 3,
      StartPeriod: 600_000_000_000,
      StartInterval: 1_000_000_000,
    },
  };
}
