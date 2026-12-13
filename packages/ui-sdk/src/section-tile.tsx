import type { RoomArtwork, TileColour } from "@meetsanctum/app-sdk";
import type { LucideIcon } from "lucide-react";
import {
  useMemo,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { useShowFailed } from "./show-failed";
import { RoomIllustration } from "./room-illustration";
import { glowOf } from "./tiles";

/**
 * A tile in a room's row or an app's own page, such as a mood's: frosted
 * glass, White while active, its icon and its name, with a status under it if
 * it has one. Its icon sits in a round only where pressing it acts at once,
 * as a mood's does: one that says whether it is active. One that opens
 * something, such as a mood to edit, shows its icon alone; one in a line
 * rather than a tile is a SectionButton. A failed tap shows on it as on a
 * device's tile. One with colours, the colours the room's lights take when it
 * is pressed, glows in them from its corners, and is White while active as
 * any other.
 */
export function SectionTile(props: {
  icon: LucideIcon;
  name: string;
  status?: ReactNode;
  disabled?: boolean;
  /** Whether it is active now, for a tile that does something when pressed. */
  active?: boolean;
  /** The colours it glows in, most lights' first; none for plain glass. */
  colours?: readonly TileColour[];
  /** Whether its colours are faint, as a dim mood's are. */
  dim?: boolean;
  artwork?: RoomArtwork;
  label?: string;
  editing?: boolean;
  dragging?: boolean;
  /** How many taps on it have failed here, so it shows each. */
  failures?: number;
  children?: ReactNode;
  tileRef?: (element: HTMLButtonElement | null) => void;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel?: (event: PointerEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const Icon = props.icon;
  const { surface, wash } = useShowFailed(props.failures);
  const { tileRef, colours, dim } = props;
  const glow = useMemo(() => glowOf(colours, dim), [colours, dim]);
  return (
    <button
      ref={(element) => {
        surface.current = element;
        tileRef?.(element);
      }}
      type="button"
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      data-look={props.active ? "on" : "off"}
      data-illustrated={props.artwork && !props.active ? "" : undefined}
      data-glow={glow ? "" : undefined}
      style={glow ? ({ "--glow": glow } as CSSProperties) : undefined}
      data-editing={props.editing ? "" : undefined}
      data-dragging={props.dragging ? "" : undefined}
      onClick={props.onClick}
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
      onKeyDown={props.onKeyDown}
      className="group relative col-span-3 flex min-w-0 items-center gap-3 overflow-hidden rounded-lg px-3.5 py-3 bg-(--tile) text-left text-(--tile-ink) data-illustrated:text-white frosted transition-[opacity,transform] duration-150 outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 data-dragging:scale-[1.03] data-dragging:opacity-80 data-editing:[touch-action:none] data-[look=on]:bg-(--tile-on) data-[look=on]:text-(--tile-on-ink) data-glow:data-[look=off]:[background:var(--glow),var(--tile-glow,rgb(34_35_38/36%))] motion-reduce:transition-none [touch-action:pan-y]"
    >
      {props.artwork && !props.active && (
        <RoomIllustration
          artwork={props.artwork}
          colours={colours}
          dim={dim}
          compact
        />
      )}
      <span
        ref={wash}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-(--danger) opacity-0"
      />
      <span
        data-round={props.active === undefined ? undefined : ""}
        className="relative grid size-10 shrink-0 place-items-center rounded-full data-round:bg-(--tile-chip) group-data-[look=on]:data-round:bg-(--tile-on-ink)/8"
      >
        <Icon aria-hidden="true" className="size-[18px]" />
      </span>
      <span className="relative flex min-w-0 flex-1 flex-col gap-px leading-tight group-data-illustrated:text-shadow-[0_1px_3px_rgb(0_0_0/85%)] reduce-effects:text-shadow-none">
        <span className="truncate text-sm font-medium">{props.name}</span>
        {props.status && (
          <span className="truncate text-[13px] font-medium text-(--tile-secondary) group-data-illustrated:text-white/90 group-data-[look=on]:text-(--tile-on-ink)/65">
            {props.status}
          </span>
        )}
      </span>
      {props.children}
    </button>
  );
}
