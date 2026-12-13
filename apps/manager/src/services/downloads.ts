import type { Log } from "../docker-resources.js";
import { errorMessage, pullImage, type DockerClientLike } from "../docker.js";

export function serviceDownloads(
  docker: DockerClientLike,
  log: Log,
  onChange?: () => void | Promise<void>,
) {
  type Download = { image: string; failedAt?: number; problem?: string };

  // A large image that failed to download is tried again after this.
  const downloadAgainMs = 5 * 60_000;
  // Large images on their way, or the last that failed, by service.
  const downloads = new Map<string, Download>();
  // Downloads a large image while the reconcile goes on, then reconciles
  // again; one that fails waits a while before it's tried again.
  function download(name: string, image: string) {
    const last = downloads.get(name);
    if (
      last?.image === image &&
      (last.failedAt === undefined ||
        Date.now() - last.failedAt < downloadAgainMs)
    ) {
      return last;
    }
    const started: Download = { image };
    downloads.set(name, started);
    log(`Downloading ${image} for ${name}`);
    void pullImage(docker, image).then(
      () => {
        if (downloads.get(name) !== started) return;
        downloads.delete(name);
        void onChange?.();
      },
      (error: unknown) => {
        const problem = errorMessage(error);
        log(`${name}: couldn't download ${image}: ${problem}`);
        if (downloads.get(name) !== started) return;
        downloads.set(name, { image, failedAt: Date.now(), problem });
        void onChange?.();
      },
    );
    return started;
  }

  return download;
}
