// What a reading picker says in English: its field, its list and how old
// each reading is. A caller names what is chosen and can say what a search
// that finds nothing means for its own readings.

const minuteMs = 60_000;

export const en = {
  choose: "Choose…",
  cancel: "Cancel",
  search: "Search",
  noResults: (query: string) =>
    `Nothing matches “${query}”. Search by name or room.`,
  empty: "There's nothing to choose yet.",
  /** A reading that hasn't come yet. */
  checking: "Checking…",
  /** How long ago a reading came: "3 min ago". */
  age: (ms: number) => {
    const minutes = Math.floor(ms / minuteMs);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.floor(hours / 24);
    return days === 1 ? "1 day ago" : `${days} days ago`;
  },
  // Beside the warning icon, only when there's no age to show instead.
  outOfDate: "Out of date",
  // What a screen reader hears beyond what a row shows.
  outOfDateSpoken: "out of date",
  chosen: "chosen",
  field: (label: string, parts: string[]) => `${label}: ${parts.join(", ")}`,
};
