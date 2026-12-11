// The roadmap: what's in review, in progress, in planning, in the backlog and
// done, as titles and the parts of the product each belongs to. It holds
// only what the page shows, so the server hands the browser nothing more.

export type Status = "review" | "progress" | "planning" | "backlog" | "done";

export const statuses = [
  "review",
  "progress",
  "planning",
  "backlog",
  "done",
] as const;

export const statusNames: Record<Status, string> = {
  review: "In review",
  progress: "In progress",
  planning: "In planning",
  backlog: "Backlog",
  done: "Done",
};

/** A part of the product, such as Devices or the Assistant. */
export interface Product {
  name: string;
  /** A colour for its dot, as #rrggbb. */
  color: string;
}

interface ItemBase {
  id: string;
  title: string;
  products: Product[];
}

/** Done items always have a completion date for their month in the list. */
export type Item = ItemBase &
  (
    | { status: "done"; doneAt: string }
    | { status: Exclude<Status, "done">; doneAt?: never }
  );

export interface Roadmap {
  /** What's coming, in the order it's worked on, then what's done, newest first. */
  items: Item[];
  /** Every product an item belongs to, by name. */
  products: Product[];
}

/** What the status filter shows: what's coming, or one status. */
export type Show = "all" | Status;

export const shows = ["all", ...statuses] as const;

export function isShow(value: unknown): value is Show {
  return (
    typeof value === "string" && (shows as readonly string[]).includes(value)
  );
}

/** One group of the list: a status, or the month things were done in. */
export interface Group {
  id: string;
  name: string;
  status: Status;
  items: Item[];
  /** What the group says when nothing in it matches. */
  empty: string;
  /** Whether it starts open. */
  open: boolean;
}

const coming = ["review", "progress", "planning", "backlog"] as const;

// Done items fall into months by the time in Zurich, where Sanctum is made.
const timeZone = "Europe/Zurich";
const monthKey = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
});
const monthName = new Intl.DateTimeFormat("en-GB", {
  timeZone,
  year: "numeric",
  month: "long",
});

export function inProduct(item: Item, product: string | null) {
  return !product || item.products.some((p) => p.name === product);
}

/** How many items each choice of the status filter shows, in one product. */
export function statusCounts(items: Item[], product: string | null) {
  const counts: Record<Show, number> = {
    all: 0,
    review: 0,
    progress: 0,
    planning: 0,
    backlog: 0,
    done: 0,
  };
  for (const item of items) {
    if (!inProduct(item, product)) continue;
    counts[item.status]++;
    if (item.status !== "done") counts.all++;
  }
  return counts;
}

/** How many items each product has, among those the status filter shows. */
export function productCount(
  items: Item[],
  show: Show,
  product: string | null,
) {
  return items.filter(
    (item) =>
      (show === "all" ? item.status !== "done" : item.status === show) &&
      inProduct(item, product),
  ).length;
}

/**
 * The groups the list shows. All is what's coming, a group per status, done
 * left out; Done is a group per month, the latest open and the rest folded.
 */
export function groupsFor(
  items: Item[],
  show: Show,
  product: string | null,
): Group[] {
  const shown = items.filter((item) => inProduct(item, product));
  if (show === "done") {
    const months = new Map<string, Group>();
    for (const item of shown) {
      if (item.status !== "done") continue;
      const at = new Date(item.doneAt);
      const key = monthKey.format(at);
      let month = months.get(key);
      if (!month) {
        month = {
          id: key,
          name: monthName.format(at),
          status: "done",
          items: [],
          empty: "",
          open: months.size === 0,
        };
        months.set(key, month);
      }
      month.items.push(item);
    }
    return [...months.values()];
  }
  const forProduct = product ? ` for ${product}` : "";
  const empty: Record<(typeof coming)[number], string> = {
    review: `Nothing in review${forProduct} right now.`,
    progress: `Nothing in progress${forProduct} right now.`,
    planning: `Nothing in planning${forProduct} right now.`,
    backlog: product
      ? `Nothing in the backlog for ${product}.`
      : "The backlog is empty.",
  };
  return coming
    .filter((status) => show === "all" || show === status)
    .map((status) => ({
      id: status,
      name: statusNames[status],
      status,
      items: shown.filter((item) => item.status === status),
      empty: empty[status],
      open: true,
    }));
}
