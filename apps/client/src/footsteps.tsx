import { cn } from "cn";
import { createLucideIcon } from "lucide-react";

// Lucide's footprints as two glyphs, one foot each, on the same grid, so a
// room's line can step them in turn while there is motion: one foot, the
// other, again, then a rest (styles.css). Each foot is its own element, so
// only its transform and opacity change and a weak display composites
// them. Under Reduce motion they stand still.

const LeftFoot = createLucideIcon("footprints-left", [
  [
    "path",
    {
      d: "M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z",
      key: "sole",
    },
  ],
  ["path", { d: "M4 13h4", key: "arch" }],
]);

const RightFoot = createLucideIcon("footprints-right", [
  [
    "path",
    {
      d: "M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z",
      key: "sole",
    },
  ],
  ["path", { d: "M16 17h4", key: "arch" }],
]);

/** The footprints, stepping while `walking`. */
export function Footsteps(props: { walking: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "footsteps inline-grid shrink-0",
        props.walking && "footsteps-walking",
        props.className,
      )}
    >
      <LeftFoot className="footsteps-left col-start-1 row-start-1" />
      <RightFoot className="footsteps-right col-start-1 row-start-1" />
    </span>
  );
}
