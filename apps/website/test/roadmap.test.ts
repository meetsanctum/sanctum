import { unstable_cache } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchRoadmap,
  type LinearIssue,
  toRoadmap,
} from "../src/roadmap/linear";
import {
  groupsFor,
  type Item,
  productCount,
  statusCounts,
} from "../src/roadmap/roadmap";

// The roadmap, from Linear's issues to the groups the page lists.

vi.mock("next/cache", () => ({
  unstable_cache: vi.fn((read) => read),
}));

let next = 0;
// A status Linear's team has of each kind.
const names: Record<string, string> = {
  backlog: "Backlog",
  unstarted: "Ready",
  started: "In Progress",
  completed: "Done",
  canceled: "Canceled",
};
function issue(
  type: string,
  labels: [name: string, color: string][] = [],
  more: Partial<LinearIssue> = {},
): LinearIssue {
  next++;
  return {
    id: `issue-${next}`,
    title: `Example ${next}`,
    sortOrder: next,
    completedAt: null,
    archivedAt: null,
    state: { type, name: names[type] ?? type, position: 0 },
    labels: {
      nodes: labels.map(([name, color]) => ({
        name,
        color,
        parent: { name: "Product" },
      })),
    },
    ...more,
  };
}

const devices: [string, string] = ["Devices", "#D9A13B"];
const apps: [string, string] = ["Apps", "#9b7ede"];

describe("the roadmap from Linear", () => {
  it("names each kind of status as the page does, and leaves out the rest", () => {
    const roadmap = toRoadmap([
      issue("backlog"),
      issue("unstarted"),
      issue("started"),
      issue("started", [], {
        state: { type: "started", name: "In Review", position: 1 },
      }),
      issue("completed", [], { completedAt: "2026-12-01T10:00:00Z" }),
      issue("canceled"),
      issue("triage"),
    ]);
    expect(roadmap.items.map((item) => item.status)).toEqual([
      "review",
      "progress",
      "planning",
      "backlog",
      "done",
    ]);
  });

  it("keeps only the title and the Product labels, each with its colour", () => {
    const one = issue("started", [devices, apps]);
    one.labels.nodes.push(
      { name: "Public", color: "#26b5ce", parent: null },
      { name: "Bug", color: "#eb5757", parent: { name: "Kind" } },
      { name: "Setup", color: "blue", parent: { name: "product" } },
    );
    const { items, products } = toRoadmap([one]);
    expect(items[0]).toEqual({
      id: one.id,
      title: one.title,
      status: "progress",
      products: [
        { name: "Apps", color: "#9b7ede" },
        { name: "Devices", color: "#d9a13b" },
        { name: "Setup", color: "#c5c7ca" },
      ],
    });
    expect(products.map((p) => p.name)).toEqual(["Apps", "Devices", "Setup"]);
  });

  it("reads In Review by its name, whatever its case, and any other started status as in progress", () => {
    const roadmap = toRoadmap([
      issue("started", [], {
        state: { type: "started", name: " in review ", position: 1 },
      }),
      issue("started", [], {
        state: { type: "started", name: "In Testing", position: 2 },
      }),
      issue("unstarted", [], {
        state: { type: "unstarted", name: "In Review", position: 0 },
      }),
    ]);
    expect(roadmap.items.map((item) => item.status)).toEqual([
      "review",
      "progress",
      "planning",
    ]);
  });

  it("orders what's coming by status, a later one first, then Linear's order, and what's done newest first", () => {
    const review = issue("started", [], { sortOrder: 5 });
    review.state = { type: "started", name: "In Review", position: 2 };
    const testing = issue("started", [], { sortOrder: 7 });
    testing.state = { type: "started", name: "In Testing", position: 1 };
    const progressLate = issue("started", [], { sortOrder: 9 });
    const progressEarly = issue("started", [], { sortOrder: -3 });
    const older = issue("completed", [], {
      completedAt: "2026-11-02T10:00:00Z",
    });
    const newer = issue("completed", [], {
      completedAt: "2026-12-02T10:00:00Z",
    });
    const { items } = toRoadmap([
      older,
      progressLate,
      newer,
      progressEarly,
      testing,
      review,
    ]);
    expect(items.map((item) => item.id)).toEqual([
      review.id,
      testing.id,
      progressEarly.id,
      progressLate.id,
      newer.id,
      older.id,
    ]);
  });

  it("leaves completed issues without a valid completion date out of products, counts and groups", () => {
    const valid = issue("completed", [apps], {
      completedAt: "2026-12-01T10:00:00Z",
    });
    const roadmap = toRoadmap([
      issue("completed", [devices]),
      issue("completed", [devices], { completedAt: "" }),
      issue("completed", [devices], { completedAt: "invalid" }),
      valid,
    ]);
    expect(roadmap.items.map((item) => item.id)).toEqual([valid.id]);
    expect(roadmap.products.map((product) => product.name)).toEqual(["Apps"]);
    expect(statusCounts(roadmap.items, null).done).toBe(1);
    expect(productCount(roadmap.items, "done", null)).toBe(1);
    expect(
      groupsFor(roadmap.items, "done", null).flatMap((group) => group.items),
    ).toEqual(roadmap.items);
  });

  it("leaves out issues in the trash and issues without a title", () => {
    const { items } = toRoadmap([
      issue("started", [], { trashed: true }),
      issue("started", [], { title: "  " }),
    ]);
    expect(items).toEqual([]);
  });

  it("leaves archived unfinished issues out of items, products and counts, and keeps archived completions", () => {
    const archivedAt = "2026-12-05T10:00:00Z";
    const done = issue("completed", [apps], {
      archivedAt,
      completedAt: "2026-12-01T10:00:00Z",
    });
    const roadmap = toRoadmap([
      ...["backlog", "unstarted", "started"].map((type) =>
        issue(type, [devices], { archivedAt }),
      ),
      done,
    ]);
    expect(roadmap.items.map((item) => item.id)).toEqual([done.id]);
    expect(roadmap.products.map((product) => product.name)).toEqual(["Apps"]);
    expect(statusCounts(roadmap.items, null)).toEqual({
      all: 0,
      review: 0,
      backlog: 0,
      planning: 0,
      progress: 0,
      done: 1,
    });
  });

  it("lists and counts each issue once when pages overlap", () => {
    const one = issue("started", [apps]);
    const roadmap = toRoadmap([
      one,
      {
        ...one,
        title: "Changed title",
        labels: issue("started", [devices]).labels,
      },
    ]);
    expect(roadmap.items.map((item) => [item.id, item.title])).toEqual([
      [one.id, one.title],
    ]);
    expect(roadmap.products.map((product) => product.name)).toEqual(["Apps"]);
    expect(statusCounts(roadmap.items, null).progress).toBe(1);
  });
});

describe("the roadmap's groups", () => {
  const product = (name: string) => ({ name, color: "#c5c7ca" });
  const items: Item[] = [
    { id: "r", title: "R", status: "review", products: [product("Devices")] },
    { id: "a", title: "A", status: "progress", products: [product("Apps")] },
    { id: "b", title: "B", status: "backlog", products: [product("Devices")] },
    { id: "c", title: "C", status: "backlog", products: [] },
    {
      id: "d",
      title: "D",
      status: "done",
      products: [product("Apps")],
      doneAt: "2026-12-03T10:00:00Z",
    },
    {
      id: "e",
      title: "E",
      status: "done",
      products: [product("Devices")],
      // Still November in UTC, already December in Zurich.
      doneAt: "2026-11-30T23:30:00Z",
    },
    {
      id: "f",
      title: "F",
      status: "done",
      products: [product("Apps")],
      doneAt: "2026-10-15T10:00:00Z",
    },
  ];

  it("shows what's coming under All, a group per status, done left out", () => {
    const groups = groupsFor(items, "all", null);
    expect(groups.map((g) => [g.name, g.items.map((i) => i.id)])).toEqual([
      ["In review", ["r"]],
      ["In progress", ["a"]],
      ["In planning", []],
      ["Backlog", ["b", "c"]],
    ]);
    expect(groups[2]?.empty).toBe("Nothing in planning right now.");
    expect(groupsFor(items, "review", "Apps")[0]?.empty).toBe(
      "Nothing in review for Apps right now.",
    );
  });

  it("shows what's done by month in Zurich, only the latest open", () => {
    const groups = groupsFor(items, "done", null);
    expect(
      groups.map((g) => [g.name, g.open, g.items.map((i) => i.id)]),
    ).toEqual([
      ["December 2026", true, ["d", "e"]],
      ["October 2026", false, ["f"]],
    ]);
  });

  it("shows one product's items, and says so where a group has none", () => {
    const groups = groupsFor(items, "progress", "Devices");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toEqual([]);
    expect(groups[0]?.empty).toBe("Nothing in progress for Devices right now.");
    expect(
      groupsFor(items, "done", "Devices").map((g) => g.items.map((i) => i.id)),
    ).toEqual([["e"]]);
  });

  it("counts each filter's choices within the other's", () => {
    expect(statusCounts(items, null)).toEqual({
      all: 4,
      review: 1,
      progress: 1,
      planning: 0,
      backlog: 2,
      done: 3,
    });
    expect(statusCounts(items, "Apps")).toEqual({
      all: 1,
      review: 0,
      progress: 1,
      planning: 0,
      backlog: 0,
      done: 2,
    });
    expect(productCount(items, "all", null)).toBe(4);
    expect(productCount(items, "done", "Apps")).toBe(2);
    expect(productCount(items, "backlog", "Devices")).toBe(1);
  });
});

describe("asking Linear", () => {
  beforeEach(() => vi.mocked(unstable_cache).mockClear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks nothing without a key", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await fetchRoadmap("")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(unstable_cache).not.toHaveBeenCalled();
  });

  it("reads every page, with the key, and only public issues that aren't sub-issues", async () => {
    const first = issue("started", [], {
      state: { type: "started", name: "In Review", position: 1 },
    });
    const second = issue("backlog");
    const bodies: { query: string; variables: { after: string | null } }[] = [];
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get("authorization")).toBe("lin_key");
      expect(init.cache).toBe("no-store");
      expect(init).not.toHaveProperty("next");
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      const last = body.variables.after === "cursor";
      return Response.json({
        data: {
          issues: {
            nodes: [last ? second : first],
            pageInfo: {
              hasNextPage: !last,
              endCursor: last ? null : "cursor",
            },
          },
        },
      });
    });
    vi.stubGlobal("fetch", fetch);
    const roadmap = await fetchRoadmap("lin_key");
    expect(roadmap?.items.map((item) => item.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(roadmap?.items[0]?.status).toBe("review");
    expect(bodies.map((body) => body.variables.after)).toEqual([
      null,
      "cursor",
    ]);
    expect(bodies[0]?.query).toMatch(/issues\(\s*first: 50\b/);
    expect(bodies[0]?.query).toContain('eqIgnoreCase: "Public"');
    expect(bodies[0]?.query).toContain("parent: { null: true }");
    expect(bodies[0]?.query).toContain("archivedAt");
    expect(bodies[0]?.query).toMatch(/state\s*\{[^}]*\bname\b/);
    expect(unstable_cache).toHaveBeenCalledTimes(1);
    const [read, keys, options] = vi.mocked(unstable_cache).mock.calls[0]!;
    expect(keys?.[0]).toBe("roadmap");
    expect(keys?.[1]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(keys)).not.toContain("lin_key");
    expect(options).toEqual({ revalidate: 600 });

    // A refresh reads the entire list again, including both pages.
    fetch.mockClear();
    expect(await read()).toEqual(roadmap);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("uses a separate cache entry for each credential without putting the credential in the key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 401 })),
    );
    await fetchRoadmap("first_key");
    await fetchRoadmap("second_key");
    await fetchRoadmap("first_key");
    const keys = vi.mocked(unstable_cache).mock.calls.map((call) => call[1]);
    expect(keys[0]).toEqual(keys[2]);
    expect(keys[0]).not.toEqual(keys[1]);
    expect(JSON.stringify(keys)).not.toMatch(/first_key|second_key/);
  });

  it.each([false, true])(
    "returns a list at the page limit only if it is complete (more pages: %s)",
    async (hasNextPage) => {
      const one = issue("started");
      let pages = 0;
      const fetch = vi.fn(async () => {
        pages++;
        return Response.json({
          data: {
            issues: {
              nodes: pages === 1 ? [one] : [],
              pageInfo: {
                hasNextPage: pages < 20 || hasNextPage,
                endCursor: `cursor-${pages}`,
              },
            },
          },
        });
      });
      vi.stubGlobal("fetch", fetch);
      const roadmap = await fetchRoadmap("lin_key");
      expect(roadmap).toEqual(hasNextPage ? null : toRoadmap([one]));
      expect(fetch).toHaveBeenCalledTimes(20);
    },
  );

  it("shares one five-second deadline across every page", async () => {
    const controller = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    const signals: (AbortSignal | null | undefined)[] = [];
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      signals.push(init.signal);
      if (signals.length === 2) {
        controller.abort();
        init.signal?.throwIfAborted();
      }
      return Response.json({
        data: {
          issues: {
            nodes: [issue("started")],
            pageInfo: { hasNextPage: true, endCursor: "cursor" },
          },
        },
      });
    });
    vi.stubGlobal("fetch", fetch);
    expect(await fetchRoadmap("lin_key")).toBeNull();
    expect(signals).toEqual([controller.signal, controller.signal]);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives nothing when Linear refuses or answers with errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 401 })),
    );
    expect(await fetchRoadmap("lin_key")).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ errors: [{ message: "No" }] })),
    );
    expect(await fetchRoadmap("lin_key")).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await fetchRoadmap("lin_key")).toBeNull();
  });
});
