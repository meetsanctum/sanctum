import { createHash } from "node:crypto";

import { unstable_cache } from "next/cache";

import type { Item, Product, Roadmap, Status } from "./roadmap";

// The roadmap comes from Linear, where the work is tracked: every issue with
// the Public label that isn't a sub-issue, by its title, its status and its
// labels in the Product group. Nothing else of an issue leaves Linear.

const endpoint = "https://api.linear.app/graphql";

/** The label that puts an issue on the roadmap. */
export const publicLabel = "Public";
/** The label group whose labels name the parts of the product. */
export const productGroup = "Product";
/** The started status that says the work waits only on its review. */
export const reviewState = "In Review";

const query = `query Roadmap($after: String) {
  issues(
    first: 50
    after: $after
    includeArchived: true
    filter: {
      labels: { some: { name: { eqIgnoreCase: "${publicLabel}" } } }
      parent: { null: true }
      state: { type: { in: ["backlog", "unstarted", "started", "completed"] } }
    }
  ) {
    nodes {
      id
      title
      sortOrder
      completedAt
      archivedAt
      trashed
      state { type name position }
      labels(first: 50) { nodes { name color parent { name } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

/** An issue as the query above answers with it. */
export interface LinearIssue {
  id: string;
  title: string;
  sortOrder: number;
  completedAt: string | null;
  archivedAt: string | null;
  trashed?: boolean | null;
  state: { type: string; name: string; position: number };
  labels: {
    nodes: { name: string; color: string; parent: { name: string } | null }[];
  };
}

// Linear's kinds of status, as the page names them: In Refinement and Ready
// are in planning, which promises no more than that they're being worked
// out. Of the started ones, In Review is in review and the rest, In
// Progress, are in progress.
const byType: Record<string, Status> = {
  started: "progress",
  unstarted: "planning",
  backlog: "backlog",
  completed: "done",
};

function statusOf(state: LinearIssue["state"]): Status | undefined {
  if (
    state.type === "started" &&
    state.name.trim().toLowerCase() === reviewState.toLowerCase()
  )
    return "review";
  return byType[state.type];
}

// A dot in a colour Linear doesn't give is drawn in the page's silver.
const fallbackColor = "#c5c7ca";

/** The roadmap from Linear's issues, ordered as the page lists them. */
export function toRoadmap(issues: LinearIssue[]): Roadmap {
  const products = new Map<string, Product>();
  const kept: { item: Item; issue: LinearIssue }[] = [];
  const seen = new Set<string>();
  for (const issue of issues) {
    if (seen.has(issue.id)) continue;
    seen.add(issue.id);
    const status = statusOf(issue.state);
    if (!status || issue.trashed) continue;
    if (issue.archivedAt && status !== "done") continue;
    if (
      status === "done" &&
      (!issue.completedAt || !Number.isFinite(Date.parse(issue.completedAt)))
    )
      continue;
    const title = issue.title.trim();
    if (!title) continue;
    const own: Product[] = [];
    for (const label of issue.labels.nodes) {
      if (label.parent?.name.toLowerCase() !== productGroup.toLowerCase())
        continue;
      const color = /^#[0-9a-f]{6}$/i.test(label.color)
        ? label.color.toLowerCase()
        : fallbackColor;
      const product = products.get(label.name) ?? { name: label.name, color };
      products.set(label.name, product);
      own.push(product);
    }
    own.sort((a, b) => a.name.localeCompare(b.name, "en"));
    const base = { id: issue.id, title, products: own };
    const item: Item =
      status === "done"
        ? { ...base, status, doneAt: issue.completedAt! }
        : { ...base, status };
    kept.push({ item, issue });
  }

  // What's coming goes by roadmap status, a later one first. Within each,
  // Linear's statuses go by position, later first, then by its manual order.
  // What's done goes newest first.
  const rank: Record<Status, number> = {
    review: 0,
    progress: 1,
    planning: 2,
    backlog: 3,
    done: 4,
  };
  kept.sort((a, b) => {
    const byStatus = rank[a.item.status] - rank[b.item.status];
    if (byStatus) return byStatus;
    if (a.item.status === "done")
      return (b.item.doneAt ?? "").localeCompare(a.item.doneAt ?? "");
    return (
      b.issue.state.position - a.issue.state.position ||
      a.issue.sortOrder - b.issue.sortOrder
    );
  });

  return {
    items: kept.map(({ item }) => item),
    products: [...products.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    ),
  };
}

/**
 * The roadmap, asked of Linear at most once every ten minutes. Null without
 * LINEAR_API_KEY or an answer, and the page then says it can't show it.
 */
export async function fetchRoadmap(
  apiKey = process.env.LINEAR_API_KEY,
): Promise<Roadmap | null> {
  if (!apiKey) return null;
  try {
    // Cache all pages together, with a key that keeps the credential private.
    return await unstable_cache(
      () => readRoadmap(apiKey),
      ["roadmap", createHash("sha256").update(apiKey).digest("hex")],
      { revalidate: 600 },
    )();
  } catch {
    return null;
  }
}

// Throws rather than answering null when Linear fails, so the cache keeps no
// failure and the next request asks again.
async function readRoadmap(apiKey: string): Promise<Roadmap> {
  const issues: LinearIssue[] = [];
  const signal = AbortSignal.timeout(5000);
  let after: string | null = null;
  // Fifty issues keep each query below the complexity limit; twenty pages
  // bound the work without presenting an incomplete list.
  for (let page = 0; page < 20; page++) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: apiKey },
      body: JSON.stringify({ query, variables: { after } }),
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error(`Linear answered ${response.status}`);
    const answer = (await response.json()) as {
      data?: {
        issues?: {
          nodes: LinearIssue[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      };
    };
    const found = answer.data?.issues;
    if (!found) throw new Error("Linear answered without issues");
    issues.push(...found.nodes);
    if (!found.pageInfo.hasNextPage) return toRoadmap(issues);
    if (!found.pageInfo.endCursor) throw new Error("Linear gave no cursor");
    after = found.pageInfo.endCursor;
  }
  throw new Error("More public issues than the roadmap reads");
}
