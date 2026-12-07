import { afterEach, describe, expect, it, vi } from "vitest";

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

let next = 0;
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
    state: { type, position: 0 },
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
      issue("completed", [], { completedAt: "2026-12-01T10:00:00Z" }),
      issue("canceled"),
      issue("triage"),
    ]);
    expect(roadmap.items.map((item) => item.status)).toEqual([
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

  it("orders what's coming by status, a later one first, then Linear's order, and what's done newest first", () => {
    const review = issue("started", [], { sortOrder: 5 });
    review.state.position = 2;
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
      review,
      progressEarly,
    ]);
    expect(items.map((item) => item.id)).toEqual([
      review.id,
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
});

describe("the roadmap's groups", () => {
  const product = (name: string) => ({ name, color: "#c5c7ca" });
  const items: Item[] = [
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
      ["In progress", ["a"]],
      ["In planning", []],
      ["Backlog", ["b", "c"]],
    ]);
    expect(groups[1]?.empty).toBe("Nothing in planning right now.");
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
      all: 3,
      progress: 1,
      planning: 0,
      backlog: 2,
      done: 3,
    });
    expect(statusCounts(items, "Apps")).toEqual({
      all: 1,
      progress: 1,
      planning: 0,
      backlog: 0,
      done: 2,
    });
    expect(productCount(items, "all", null)).toBe(3);
    expect(productCount(items, "done", "Apps")).toBe(2);
    expect(productCount(items, "backlog", "Devices")).toBe(1);
  });
});

describe("asking Linear", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks nothing without a key", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await fetchRoadmap("")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads every page, with the key, and only public issues that aren't sub-issues", async () => {
    const first = issue("started");
    const second = issue("backlog");
    const bodies: { query: string; variables: { after: string | null } }[] = [];
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get("authorization")).toBe("lin_key");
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
    expect(bodies.map((body) => body.variables.after)).toEqual([
      null,
      "cursor",
    ]);
    expect(bodies[0]?.query).toMatch(/issues\(\s*first: 50\b/);
    expect(bodies[0]?.query).toContain('eqIgnoreCase: "Public"');
    expect(bodies[0]?.query).toContain("parent: { null: true }");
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
