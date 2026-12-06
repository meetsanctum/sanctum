import { useState } from "react";

import { useArtwork } from "./artwork";
import { missingArtwork } from "./media-detail";

/**
 * The picture of what plays, filling its box, cropped to it: on the
 * notification bar and in place of a player's round on its tile. Where
 * there is none, or while it is on its way, the colours the shell gives a
 * missing picture show instead.
 */
export function ArtworkFill(props: { artwork: string | undefined }) {
  const artwork = useArtwork(props.artwork);
  const url = artwork && artwork !== "missing" ? artwork.url : null;
  const [failed, setFailed] = useState<string | null>(null);
  return url && url !== failed ? (
    <img
      src={url}
      alt=""
      onError={() => setFailed(url)}
      className="block size-full object-cover"
    />
  ) : (
    <span className="block size-full" style={{ background: missingArtwork }} />
  );
}
