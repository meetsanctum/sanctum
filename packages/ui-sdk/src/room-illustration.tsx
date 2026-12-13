import type { Room, RoomArtwork, TileColour } from "@meetsanctum/app-sdk";
import { useEffect, useRef } from "react";

import { paintRoom } from "./room-artwork/scenes";
import { rgbOfTileColour } from "./tiles";

// For older rooms without an explicit choice, only an exact name suggests a
// picture. A choice in Settings always wins, including the neutral interior.
const suggestions = new Map<string, RoomArtwork>();
function suggest(artwork: RoomArtwork, ...names: string[]) {
  for (const name of names) suggestions.set(name, artwork);
}
suggest("livingRoom", "living room", "lounge", "wohnzimmer");
suggest("kitchen", "kitchen", "küche");
suggest("bedroom", "bedroom", "schlafzimmer");
suggest("diningRoom", "dining room", "esszimmer");
suggest("bathroom", "bathroom", "bad", "badezimmer");
suggest("office", "office", "home office", "arbeitszimmer", "büro");
suggest("hallway", "hall", "hallway", "flur", "diele");
suggest("nursery", "nursery", "babyzimmer");
suggest("library", "library", "bibliothek");
suggest("playroom", "playroom", "spielzimmer");
suggest("laundry", "laundry room", "laundry", "waschküche");
suggest("garage", "garage");
suggest("gym", "gym", "home gym", "fitnessraum");
suggest("terrace", "terrace", "terrasse");
suggest("garden", "garden", "garten");
suggest("storage", "storage", "storage room", "abstellraum");
suggest("powderRoom", "powder room", "guest toilet", "gäste-wc", "wc");
suggest("kidsRoom", "kids room", "kids’ room", "kids' room", "kinderzimmer");
suggest("pantry", "pantry", "speisekammer");

export function artworkOf(room: Pick<Room, "name" | "artwork">): RoomArtwork {
  return (
    room.artwork ?? suggestions.get(room.name.trim().toLowerCase()) ?? "neutral"
  );
}

/** A static illustration, drawn once per visible tile and lighting change. */
export function RoomIllustration({
  artwork,
  colours,
  dim,
  compact,
  brightness,
}: {
  artwork: RoomArtwork;
  colours?: readonly TileColour[];
  dim?: boolean;
  compact?: boolean;
  /** Average brightness of the lights in a draft, from 0 to 100. */
  brightness?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const palette = colours?.slice(0, 3).map(rgbOfTileColour) ?? [];
  const signature = palette.join("/");
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof Path2D === "undefined") return;
    const draw = () => {
      const g = canvas.getContext("2d");
      if (!g) return;
      const scale =
        canvas.clientWidth > 200 && window.devicePixelRatio > 1 ? 2 : 1;
      canvas.width = 360 * scale;
      canvas.height = 176 * scale;
      g.scale(scale, scale);
      const t =
        brightness === undefined
          ? dim
            ? 0.38
            : 1
          : Math.max(0.14, Math.pow(brightness / 75, 0.7));
      const hues = palette.length
        ? [0, 1, 2].map((i) => palette[i % palette.length]!)
        : [
            [255, 191, 112],
            [218, 148, 105],
            [173, 156, 207],
          ];
      const base = paintRoom(g, artwork, hues, [0.85 * t, 0.68 * t, 0.73 * t]);
      if (canvas.parentElement)
        canvas.parentElement.style.backgroundColor = base;
    };
    if (typeof IntersectionObserver === "undefined") return draw();
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        draw();
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [artwork, signature, dim, brightness]);
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <canvas
        ref={ref}
        className={
          compact
            ? "absolute inset-y-0 end-0 h-full w-[70%] object-cover object-[61%_57%]"
            : "size-full object-cover object-[62%_55%]"
        }
      />
      <span
        className={
          compact
            ? "absolute inset-0 bg-linear-to-r from-transparent via-black/35 to-black/5"
            : "absolute inset-0 bg-linear-to-tr from-black/50 via-transparent to-black/15"
        }
      />
    </span>
  );
}
