import type { RoomArtwork } from "@meetsanctum/app-sdk";
import { brushes, type Brushes } from "./brushes";
import { livingRoom } from "./livingRoom";
import { kitchen } from "./kitchen";
import { bedroom } from "./bedroom";
import { diningRoom } from "./diningRoom";
import { bathroom } from "./bathroom";
import { office } from "./office";
import { hallway } from "./hallway";
import { nursery } from "./nursery";
import { library } from "./library";
import { playroom } from "./playroom";
import { laundry } from "./laundry";
import { garage } from "./garage";
import { gym } from "./gym";
import { outside } from "./outside";
import { shelves } from "./shelves";
import { powderRoom } from "./powderRoom";
import { kidsRoom } from "./kidsRoom";
import { neutral } from "./neutral";

const scenes: Record<RoomArtwork, (brush: Brushes) => void> = {
  livingRoom,
  kitchen,
  bedroom,
  diningRoom,
  bathroom,
  office,
  hallway,
  nursery,
  library,
  playroom,
  laundry,
  garage,
  gym,
  garden: (b) => outside(b, false),
  terrace: (b) => outside(b, true),
  pantry: (b) => shelves(b, true),
  storage: (b) => shelves(b, false),
  powderRoom,
  kidsRoom,
  neutral,
};
export function paintRoom(
  g: CanvasRenderingContext2D,
  artwork: RoomArtwork,
  hues: number[][],
  power: number[],
) {
  const brush = brushes(g, hues, power);
  (scenes[artwork] ?? scenes.neutral)(brush);
  const { rect, W, H, across, down, color, base, shadow, spot, black } = brush;
  // The foreground falloff keeps the name and the activation control legible.
  rect(
    0,
    0,
    W,
    H,
    across(
      0,
      W,
      color(base),
      [0.21, color(base, 0.94)],
      [0.48, color(base, 0.22)],
      [0.68, color(base, 0)],
      shadow(0.12),
    ),
  );
  rect(
    0,
    0,
    W,
    H,
    down(
      0,
      H,
      shadow(0.23),
      [0.28, shadow(0)],
      [0.63, shadow(0)],
      shadow(0.52),
    ),
  );
  spot(354, 12, 51, 49, black, 0.52);
  rect(0, 0, 14, H, across(0, 14, color(base), color(base, 0)));
  return color(base);
}
