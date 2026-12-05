// How far a pull has come, from the progress Docker reports for each layer
// of the image: its download, then its extraction, each half of the layer's
// share, and each layer weighed by its size. A layer the host already has
// counts for nothing, and one whose size isn't known yet waits until it is.
// The share never goes back, though a layer that turns up late can make
// what is left larger.

/** One event of a pull, as `docker.modem.followProgress` reports it. */
export type PullEvent = {
  id?: string;
  status?: string;
  progressDetail?: { current?: number; total?: number };
};

type Layer = { size: number; downloaded: number; extracted: number };

export function createPullProgress() {
  const layers = new Map<string, Layer>();
  let highest = 0;

  function layer(id: string) {
    let found = layers.get(id);
    if (!found) {
      found = { size: 0, downloaded: 0, extracted: 0 };
      layers.set(id, found);
    }
    return found;
  }

  return {
    see(event: PullEvent) {
      const { id, status, progressDetail } = event;
      // Events without a layer say which image or digest the pull is on.
      if (!id || !status) return;
      const total = progressDetail?.total ?? 0;
      const current = progressDetail?.current ?? 0;
      switch (status) {
        case "Already exists":
          layers.delete(id);
          return;
        case "Downloading": {
          const found = layer(id);
          if (total > 0) found.size = total;
          if (found.size > 0)
            found.downloaded = Math.min(1, current / found.size);
          return;
        }
        case "Verifying Checksum":
        case "Download complete":
          layer(id).downloaded = 1;
          return;
        case "Extracting": {
          const found = layer(id);
          found.downloaded = 1;
          if (total > 0) found.extracted = Math.min(1, current / total);
          return;
        }
        case "Pull complete": {
          const found = layer(id);
          found.downloaded = 1;
          found.extracted = 1;
          return;
        }
      }
    },

    /** Between 0 and 1, and 0 until a layer's size is known. */
    share() {
      let size = 0;
      let done = 0;
      for (const each of layers.values()) {
        if (each.size === 0) continue;
        size += each.size;
        done += (each.size * (each.downloaded + each.extracted)) / 2;
      }
      if (size > 0) highest = Math.max(highest, done / size);
      return highest;
    },
  };
}
