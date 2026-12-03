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

// Where the model's archive comes from, and the size and SHA-256 of the
// archive this image uses. The space for extraction includes the model,
// the sample WAVs and room for filesystem overhead.
export const parakeetArchive = {
  url: `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${parakeetModel}.tar.bz2`,
  sha256: "1495e91b59d7fc53ddca91f3431758ec99f8fa253fdb0e1e851be0f72b14b0f9",
  bytes: 487_211_443,
  unpackedSpaceBytes: 700 * 1024 * 1024,
};

/** How long starts stop at once after an archive that isn't the pinned one,
 * so a bad download isn't fetched again at every restart while Status shows
 * the service failed. */
const mismatchWaitS = 3_600;
export const parakeetSetupProbe = "Parakeet model setup is in progress";

// Fetches the model into the data volume when it isn't there yet, the way
// the server would but checked against the pinned hash, then starts the
// server, which finds the model in place. The download goes to a hidden file
// beside the model and unpacks into a hidden folder that is renamed into
// place, so an interrupted start leaves nothing the next one mistakes for the
// model. An archive that isn't the pinned one leaves a marker with its time,
// and starts within the wait after it stop before downloading. The server logs each transcript at INFO: its words stay out of the
// container's log, which Docker keeps on the host.
export const parakeetStartScript = `
import hashlib
import logging
import os
import runpy
import shutil
import sys
import tarfile
import tempfile
import time
import urllib.request

class ArchiveMismatch(Exception):
    pass

def option(name):
    return sys.argv[sys.argv.index(name) + 1]

def ensure_model():
    data = option("--data-dir")
    model = option("--model")
    if os.path.isdir(os.path.join(data, model)):
        return
    marker = os.path.join(data, ".model-mismatch")
    wait = int(os.environ["SANCTUM_MODEL_MISMATCH_WAIT_S"])
    if os.path.exists(marker) and time.time() - os.path.getmtime(marker) < wait:
        sys.exit("Waiting after a model archive that wasn't the pinned one")
    for name in os.listdir(data):
        if name.startswith(".sanctum-"):
            path = os.path.join(data, name)
            if os.path.isdir(path):
                shutil.rmtree(path)
            else:
                os.remove(path)
    url = os.environ["SANCTUM_MODEL_URL"]
    expected = os.environ["SANCTUM_MODEL_SHA256"]
    archive_bytes = int(os.environ["SANCTUM_MODEL_ARCHIVE_BYTES"])
    unpacked_space = int(os.environ["SANCTUM_MODEL_UNPACKED_SPACE_BYTES"])
    if shutil.disk_usage(data).free < archive_bytes + unpacked_space:
        sys.exit("Not enough disk space to download and unpack the Parakeet model")

    print(f"Downloading {url}", file=sys.stderr, flush=True)
    digest = hashlib.sha256()
    received = 0
    with tempfile.TemporaryFile(dir=data, prefix=".sanctum-") as archive:
        with urllib.request.urlopen(url, timeout=60) as response:
            while block := response.read(min(1 << 20, archive_bytes - received + 1)):
                received += len(block)
                if received > archive_bytes:
                    raise ArchiveMismatch(f"The model archive exceeds {archive_bytes} bytes")
                digest.update(block)
                archive.write(block)
        found = digest.hexdigest()
        if received != archive_bytes or found != expected:
            raise ArchiveMismatch(
                f"The model archive isn't the pinned one: expected SHA-256 {expected}, found {found}"
            )
        if shutil.disk_usage(data).free < unpacked_space:
            sys.exit("Not enough disk space to unpack the Parakeet model")

        archive.seek(0)
        staging = tempfile.mkdtemp(dir=data, prefix=".sanctum-")
        try:
            with tarfile.open(fileobj=archive, mode="r:bz2") as tar:
                tar.extractall(staging)
            os.rename(os.path.join(staging, model), os.path.join(data, model))
        finally:
            shutil.rmtree(staging, ignore_errors=True)

try:
    ensure_model()
except ArchiveMismatch as error:
    with open(os.path.join(option("--data-dir"), ".model-mismatch"), "w"):
        pass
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
      `SANCTUM_MODEL_URL=${parakeetArchive.url}`,
      `SANCTUM_MODEL_SHA256=${parakeetArchive.sha256}`,
      `SANCTUM_MODEL_ARCHIVE_BYTES=${parakeetArchive.bytes}`,
      `SANCTUM_MODEL_UNPACKED_SPACE_BYTES=${parakeetArchive.unpackedSpaceBytes}`,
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
