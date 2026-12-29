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

// Where the model's files come from: one revision of the repository their
// makers publish them in, so what an address holds can't change under us,
// with each file's size and SHA-256. The space the download needs includes
// room for filesystem overhead. The sample WAVs are there to try it with.
export const parakeetDownload = {
  url: `https://huggingface.co/csukuangfj/${parakeetModel}/resolve/47ae16ffe8296c615b38407145d645adf5f9e8c0`,
  files: [
    {
      path: "tokens.txt",
      bytes: 93_939,
      sha256:
        "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    },
    {
      path: "test_wavs/en.wav",
      bytes: 184_608,
      sha256:
        "148b936b43ce7c546a866e64da059f0458aee2d65e617f16e9d94f06e8d99ed6",
    },
    {
      path: "test_wavs/de.wav",
      bytes: 121_388,
      sha256:
        "36d3c4845b9808a1656a2a2e92d884590e2db94389e6fe559643291ae0cd3710",
    },
    {
      path: "joiner.int8.onnx",
      bytes: 6_355_277,
      sha256:
        "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
    },
    {
      path: "decoder.int8.onnx",
      bytes: 11_845_274,
      sha256:
        "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
    },
    {
      path: "encoder.int8.onnx",
      bytes: 653_312_901,
      sha256:
        "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8",
    },
  ],
  spaceBytes: 700 * 1024 * 1024,
};

/** How long starts stop at once after a file that isn't the pinned one,
 * so a bad download isn't fetched again at every restart while Status shows
 * the service failed. */
const mismatchWaitS = 3_600;
export const parakeetSetupProbe = "Parakeet model setup is in progress";

// Fetches the model into the data volume when it isn't there yet, each file
// checked against its pinned hash, then starts the server, which finds the
// model in place. The files go to a hidden folder that is renamed into place
// once all of them are there, so an interrupted start leaves nothing the next
// one mistakes for the model. A file that isn't the pinned one leaves a marker
// with its pinned address and time, and starts within the wait after it stop
// before downloading only for that same address.
// The server logs each transcript at INFO: its words stay out of the
// container's log, which Docker keeps on the host.
export const parakeetStartScript = `
import hashlib
import json
import logging
import os
import runpy
import shutil
import sys
import tempfile
import time
import urllib.request

class ModelMismatch(Exception):
    pass

def option(name):
    return sys.argv[sys.argv.index(name) + 1]

def fetch(url, path, size, expected):
    print(f"Downloading {url}", file=sys.stderr, flush=True)
    digest = hashlib.sha256()
    received = 0
    with open(path, "wb") as target:
        with urllib.request.urlopen(url, timeout=60) as response:
            while block := response.read(min(1 << 20, size - received + 1)):
                received += len(block)
                if received > size:
                    raise ModelMismatch(f"{url} exceeds {size} bytes")
                digest.update(block)
                target.write(block)
    if received < size:
        raise OSError(f"{url} download ended after {received} of {size} bytes")
    found = digest.hexdigest()
    if found != expected:
        raise ModelMismatch(
            f"{url} isn't the pinned file: expected SHA-256 {expected}, found {found}"
        )

def ensure_model():
    data = option("--data-dir")
    model = option("--model")
    if os.path.isdir(os.path.join(data, model)):
        return
    marker = os.path.join(data, ".model-mismatch")
    url = os.environ["SANCTUM_MODEL_URL"]
    wait = int(os.environ["SANCTUM_MODEL_MISMATCH_WAIT_S"])
    if os.path.exists(marker) and time.time() - os.path.getmtime(marker) < wait:
        with open(marker) as source:
            if source.read() == url:
                sys.exit("Waiting after a model file that wasn't the pinned one")
    for name in os.listdir(data):
        if name.startswith(".sanctum-"):
            path = os.path.join(data, name)
            if os.path.isdir(path):
                shutil.rmtree(path)
            else:
                os.remove(path)
    files = json.loads(os.environ["SANCTUM_MODEL_FILES"])
    if shutil.disk_usage(data).free < int(os.environ["SANCTUM_MODEL_SPACE_BYTES"]):
        sys.exit("Not enough disk space to download the Parakeet model")

    staging = tempfile.mkdtemp(dir=data, prefix=".sanctum-")
    try:
        # A folder inside it, which has the usual permissions where the
        # temporary one is its owner's alone.
        folder = os.path.join(staging, model)
        for file in files:
            path = os.path.join(folder, file["path"])
            os.makedirs(os.path.dirname(path), exist_ok=True)
            fetch(f"{url}/{file['path']}", path, file["bytes"], file["sha256"])
        os.rename(folder, os.path.join(data, model))
    finally:
        shutil.rmtree(staging, ignore_errors=True)

try:
    ensure_model()
except ModelMismatch as error:
    with open(os.path.join(option("--data-dir"), ".model-mismatch"), "w") as marker:
        marker.write(os.environ["SANCTUM_MODEL_URL"])
    sys.exit(str(error))

logging.getLogger("wyoming_faster_whisper.dispatch_handler").setLevel(logging.WARNING)
runpy.run_module("wyoming_faster_whisper", run_name="__main__", alter_sys=True)
`;

const healthCheck = `
import os
import runpy
import sys

if not os.path.isdir("/data/${parakeetModel}"):
    print("${parakeetSetupProbe}")
    sys.exit(1)
runpy.run_module("wyoming_faster_whisper.health_check", run_name="__main__", alter_sys=True)
`;

export function parakeetSpec(host: { cpus: number }): ServiceSpec {
  const cpus = parakeetCpus(host.cpus);
  return {
    image: parakeetImage,
    entrypoint: [python, "-c", parakeetStartScript],
    env: [
      "TMPDIR=/tmp",
      `SANCTUM_MODEL_URL=${parakeetDownload.url}`,
      `SANCTUM_MODEL_FILES=${JSON.stringify(parakeetDownload.files)}`,
      `SANCTUM_MODEL_SPACE_BYTES=${parakeetDownload.spaceBytes}`,
      `SANCTUM_MODEL_MISMATCH_WAIT_S=${mismatchWaitS}`,
    ],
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
    // Keep the endpoint hidden during setup. Once the model is in place, the
    // image's own check asks the server to describe itself.
    healthcheck: {
      Test: ["CMD", python, "-c", healthCheck],
      Interval: 30_000_000_000,
      Timeout: 20_000_000_000,
      Retries: 3,
      StartPeriod: 600_000_000_000,
      StartInterval: 1_000_000_000,
    },
  };
}
