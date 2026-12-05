import { blobHashPattern } from "@meetsanctum/app-sdk";
import { useEffect, useRef, useState } from "react";

import { artworkField, fieldSize } from "./artwork-colour";
import { coreFetch, currentCredential } from "./core-fetch";
import { coreBaseUrl } from "./core-url";

// The picture of what a media player plays, which its state names by hash:
// fetched from the core with the client's token, as every core call is,
// shown from memory, and with the field of colours the veil takes from it
// (artwork-colour.ts). A hash names the same picture for good, so each is
// fetched once and kept for the few that were shown last; one the core no
// longer has is tried again when it's next asked for, and meanwhile is
// missing, as one is whose name isn't a hash.

// The field is a small PNG as a data: URL, a few KB, which the veil
// stretches over its glass.
type Artwork = { url: string; field: string | null };
type Picture = { blob: Blob; field: string | null };

// How many pictures stay in memory.
const keptPictures = 16;

const kept = new Map<string, Promise<Picture | null>>();
let cacheCredential: ReturnType<typeof currentCredential>;
let cacheHost: string;

// The picture is drawn at the field's size to take its colours, then the
// field is drawn on the same canvas.
async function fieldOf(picture: Blob): Promise<string | null> {
  const { width, height } = fieldSize;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(picture, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const field = artworkField(context.getImageData(0, 0, width, height).data);
    if (!field) return null;
    context.putImageData(new ImageData(field, width, height), 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    // A picture the browser can't read keeps the plain veil.
    return null;
  } finally {
    bitmap?.close();
  }
}

async function fetchArtwork(hash: string): Promise<Picture | null> {
  const answer = await coreFetch(`/api/blobs/${hash}`);
  if (!answer.ok) return null;
  const blob = await answer.blob();
  return { blob, field: await fieldOf(blob) };
}

function pictureOf(hash: string) {
  const credential = currentCredential();
  const host = coreBaseUrl();
  if (cacheCredential !== credential || cacheHost !== host) {
    kept.clear();
    cacheCredential = credential;
    cacheHost = host;
  }
  const known = kept.get(hash);
  if (known) {
    // The most recently asked for is kept longest.
    kept.delete(hash);
    kept.set(hash, known);
    return known;
  }
  const loading = fetchArtwork(hash).catch(() => null);
  kept.set(hash, loading);
  void loading.then((picture) => {
    if (!picture && kept.get(hash) === loading) kept.delete(hash);
  });
  if (kept.size > keptPictures) {
    const oldest = kept.keys().next().value;
    if (oldest !== undefined) kept.delete(oldest);
  }
  return loading;
}

/**
 * The picture a hash names, once it has arrived; "missing" when the core
 * hasn't it to give, or the name isn't a hash; null while it is on its way,
 * or without a hash.
 */
export function useArtwork(
  hash: string | null | undefined,
  loadingMode: "parallel" | "serial" = "parallel",
): Artwork | "missing" | null {
  const [shown, setShown] = useState<{
    hash: string;
    credential: ReturnType<typeof currentCredential>;
    host: string;
    artwork: Artwork | "missing";
  } | null>(null);
  const pending = useRef<Promise<Picture | null> | null>(null);
  const valid = hash && blobHashPattern.test(hash) ? hash : null;
  const credential = valid ? currentCredential() : null;
  const host = valid ? coreBaseUrl() : null;
  useEffect(() => {
    setShown(null);
    if (!valid || !host) return;
    let isCurrent = true;
    let url: string | undefined;
    const load = async () => {
      // The bar can receive new tracks faster than artwork loads. Only
      // the latest request survives the wait for the in-flight picture.
      if (loadingMode === "serial" && pending.current) await pending.current;
      if (
        !isCurrent ||
        credential !== currentCredential() ||
        host !== coreBaseUrl()
      )
        return;
      const loading = pictureOf(valid);
      if (loadingMode === "serial") pending.current = loading;
      const picture = await loading;
      if (pending.current === loading) pending.current = null;
      if (!isCurrent) return;
      if (!picture) {
        setShown({ hash: valid, credential, host, artwork: "missing" });
        return;
      }
      // The image can outlive its entry in the shared cache.
      url = URL.createObjectURL(picture.blob);
      setShown({
        hash: valid,
        credential,
        host,
        artwork: { url, field: picture.field },
      });
    };
    void load();
    return () => {
      isCurrent = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [valid, credential, host, loadingMode]);
  if (hash && !valid) return "missing";
  return shown?.hash === valid &&
    shown.credential === credential &&
    shown.host === host
    ? shown.artwork
    : null;
}
