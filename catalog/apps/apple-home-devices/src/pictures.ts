import { maxBlobBytes, type AppContext } from "@meetsanctum/app-sdk";

import type { Picture, Player, Playing } from "@meetsanctum/apple-home-connect";
import { logText } from "./companion-link.js";
import { artworkOf } from "./playing.js";

// The pictures of what one box plays: fetched once per item and picture,
// handed to the core, and kept for items that may come back, as after
// Previous. A new item's report waits a little for its picture.

// The most pictures kept for items that may come back.
const keptPictures = 8;

type Kept = { picture: Picture; hash: string | null };

export type PicturesOptions = {
  ctx: AppContext;
  /** The box's name, for the log. */
  name: () => string;
  /** How long a new item's report waits for its picture. */
  waitMs: number;
  now: () => number;
  /** The player open now: a fetched picture is kept only for its item. */
  current: () => Player | null;
  /** Reports again once a fetch ends. */
  schedule: () => void;
  /** Reports again at this moment, as when a wait ends. */
  wakeAt: (at: number) => void;
};

export function createPictures(options: PicturesOptions) {
  const { ctx, now } = options;
  // Pictures by item and picture id, newest last.
  const pictures = new Map<string, Kept>();
  const tried = new Set<string>();
  let fetching: string | null = null;
  let waitingFor: { art: string; until: number } | null = null;
  let named: string | null = null;

  function triedPicture(art: string) {
    if (tried.size >= 64) tried.clear();
    tried.add(art);
  }

  async function fetch(open: Player, art: string) {
    fetching = art;
    let picture: Picture | null = null;
    try {
      picture = await open.picture(600);
      // One too big to keep as a blob is left out.
      if (picture && picture.data.byteLength > maxBlobBytes) picture = null;
    } catch (error) {
      ctx.log(
        `Couldn't fetch the picture for ${logText(options.name())}: ` +
          logText(error instanceof Error ? error.message : String(error)),
      );
    }
    fetching = null;
    // The reply doesn't say which item it's for: kept only if the same
    // item still plays.
    const still =
      options.current() === open &&
      open.playing.artwork !== false &&
      artworkOf(open.playing) === art;
    if (still) {
      if (picture) {
        pictures.set(art, { picture, hash: null });
        while (pictures.size > keptPictures) {
          pictures.delete(pictures.keys().next().value!);
        }
      } else {
        triedPicture(art);
      }
    }
    options.schedule();
  }

  return {
    /**
     * The picture to name for what plays, fetching it where it's new: its
     * hash, "wait" while a new item's picture is on its way, or nothing.
     */
    async pictureFor(open: Player, playing: Playing, item: string) {
      if (playing.artwork === false) return undefined;
      const art = artworkOf(playing, item);
      const kept = pictures.get(art);
      if (kept) {
        // Put again where the report doesn't name it now: the core lets a
        // picture go a minute after nothing names it.
        if (kept.hash === null || kept.hash !== named) {
          try {
            kept.hash = (await ctx.blobs.put(kept.picture)).hash;
          } catch (error) {
            pictures.delete(art);
            triedPicture(art);
            ctx.log(
              `Couldn't hand over the picture for ${logText(options.name())}: ` +
                logText(error instanceof Error ? error.message : String(error)),
            );
            return undefined;
          }
        }
        return kept.hash;
      }
      if (!tried.has(art) && fetching === null) void fetch(open, art);
      if (playing.artwork === true && fetching === art) {
        if (waitingFor?.art !== art) {
          waitingFor = { art, until: now() + options.waitMs };
        }
        if (now() < waitingFor.until) {
          options.wakeAt(waitingFor.until);
          return "wait" as const;
        }
      }
      return undefined;
    },

    /** The picture the last report named, or none. */
    named(hash: string | null) {
      named = hash;
    },
  };
}
