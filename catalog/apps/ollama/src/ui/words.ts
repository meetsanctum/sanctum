import { number, plural } from "@meetsanctum/ui-sdk";

import type { OllamaStatus } from "../index";
import type { Said } from "../words";

// How Ollama's page says sizes, what this Sanctum has, and how a download is
// getting on, in the screen's language (../words.en.ts). Sizes are in
// decimal gigabytes, as Ollama and the downloads themselves give them.

const gb = 1_000_000_000;

/** Gigabytes with a decimal at most: "1.4", "2". */
const gigabytes = ({ language }: Said, bytes: number) =>
  number(language, bytes / gb, { maximumFractionDigits: 1 });

/** A size such as 1.4 GB, or 640 MB under a gigabyte. */
export function sizeText(said: Said, bytes: number) {
  if (bytes === 0) return `${number(said.language, 0)} MB`;
  if (bytes < gb) {
    const megabytes = Math.max(1, Math.round(bytes / 1_000_000));
    return `${number(said.language, megabytes)} MB`;
  }
  return `${gigabytes(said, bytes)} GB`;
}

/** A model's size and the memory it takes: "2.5 GB · uses about 3.2 GB of memory". */
export function modelLine(
  said: Said,
  model: { sizeBytes: number; memoryBytes: number | null },
) {
  return [
    sizeText(said, model.sizeBytes),
    model.memoryBytes !== null &&
      said.words.usesAbout(sizeText(said, model.memoryBytes)),
  ]
    .filter(Boolean)
    .join(" · ");
}

type Capacity = NonNullable<OllamaStatus["offered"][number]["memory"]>;

// "3.2 of 4 GB": the room's unit, once.
function ofText(said: Said, { neededBytes, roomBytes }: Capacity) {
  const { of } = said.words.capacity;
  if (roomBytes < gb || neededBytes < gb) {
    return of(sizeText(said, neededBytes), sizeText(said, roomBytes));
  }
  return of(gigabytes(said, neededBytes), sizeText(said, roomBytes));
}

/**
 * What a model takes of the memory free for models: "Uses 2 of 4 GB
 * memory", or what's wrong with it first: "Tight · uses 3.2 of 4 GB memory",
 * "Too large · needs 6.5 of 4 GB memory".
 */
export function memoryCapacityLine(said: Said, memory: Capacity) {
  const words = said.words.capacity;
  const of = ofText(said, memory);
  if (memory.state === "fits") return words.fitsMemory(of);
  return memory.state === "tooLarge"
    ? `${words.tooLarge} · ${words.needsMemory(of)}`
    : `${words.tight} · ${words.usesMemory(of)}`;
}

/**
 * Its download, or, where storage is tight or too small, what it needs of
 * the storage free: "1.4 GB download", "Tight · needs 2 of 2.4 GB storage".
 */
export function storageCapacityLine(
  said: Said,
  storage: Capacity | null,
  sizeBytes: number,
) {
  const words = said.words.capacity;
  if (!storage || storage.state === "fits") {
    return words.download(sizeText(said, sizeBytes));
  }
  const state = storage.state === "tooLarge" ? words.tooLarge : words.tight;
  return `${state} · ${words.needsStorage(ofText(said, storage))}`;
}

/** How much of the memory free for models it takes, from 0 to 100 and over. */
export function shareOf({ neededBytes, roomBytes }: Capacity) {
  return roomBytes > 0 ? Math.round((neededBytes / roomBytes) * 100) : Infinity;
}

/**
 * What's free for models, beside the section's heading: storage too where
 * it holds a model back.
 */
export function roomHint(said: Said, offered: OllamaStatus["offered"]) {
  const memory = offered.find((model) => model.memory)?.memory;
  const storage = offered.find((model) => model.storage)?.storage;
  if (!memory) return undefined;
  const isStorageShort = offered.some(
    (model) => model.storage && model.storage.state !== "fits",
  );
  const room = sizeText(said, memory.roomBytes);
  return isStorageShort && storage
    ? said.words.freeWithStorage(room, sizeText(said, storage.roomBytes))
    : said.words.free(room);
}

type Host = OllamaStatus["host"];

export function processorLine({ language, words }: Said, { processor }: Host) {
  const count = plural(language, processor.cores, words.cores);
  const named = processor.name
    ? words.namedCores(processor.name, count)
    : count;
  return processor.isLikelySlow
    ? words.processorSlow(named)
    : words.processor(named);
}

export function memoryLine(said: Said, { memory }: Host) {
  return memory
    ? said.words.memory(
        sizeText(said, memory.totalBytes),
        sizeText(said, memory.roomBytes),
      )
    : null;
}

export function storageLine(said: Said, { storage }: Host) {
  return storage ? said.words.storage(sizeText(said, storage.freeBytes)) : null;
}

type Download = OllamaStatus["downloads"][number];

/** How a download is getting on: "Downloading · 0.6 of 1.4 GB · about 2 minutes left". */
export function downloadLine(said: Said, download: Download) {
  const words = said.words.progress;
  if (download.problem) {
    return words.failed(
      download.problemCode === "interrupted"
        ? words.interrupted
        : download.problem,
    );
  }
  if (download.totalBytes === 0) return words.starting;
  const completed = number(said.language, download.completedBytes / gb, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const parts = [
    words.downloading,
    said.words.capacity.of(completed, sizeText(said, download.totalBytes)),
  ];
  const left = download.totalBytes - download.completedBytes;
  if (download.bytesPerSecond && download.bytesPerSecond > 0 && left > 0) {
    const minutes = Math.round(left / download.bytesPerSecond / 60);
    parts.push(
      minutes < 1
        ? words.lessThanAMinute
        : minutes === 1
          ? words.aMinute
          : words.minutes(minutes),
    );
  }
  return parts.join(" · ");
}

/** How far a download has come, from 0 to 100. */
export function percentOf(download: Download) {
  return download.totalBytes > 0
    ? Math.round((download.completedBytes / download.totalBytes) * 100)
    : 0;
}
