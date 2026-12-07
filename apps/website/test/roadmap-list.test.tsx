// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RoadmapList } from "../src/app/roadmap/roadmap-list";
import type { Item } from "../src/roadmap/roadmap";

// The roadmap's list and its two filters, as someone uses them.

const apps = { name: "Apps", color: "#9b7ede" };
const devices = { name: "Devices", color: "#d9a13b" };
const items: Item[] = [
  {
    id: "a",
    title: "Example in progress",
    status: "progress",
    products: [apps],
  },
  {
    id: "b",
    title: "Example in planning",
    status: "planning",
    products: [devices],
  },
  { id: "c", title: "Example in the backlog", status: "backlog", products: [] },
  {
    id: "d",
    title: "Example done",
    status: "done",
    products: [devices],
    doneAt: "2026-12-03T10:00:00Z",
  },
  {
    id: "e",
    title: "Example done before",
    status: "done",
    products: [apps],
    doneAt: "2026-11-03T10:00:00Z",
  },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/roadmap");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function render(show: "all" | "done" = "all", product: string | null = null) {
  act(() =>
    root.render(
      <RoadmapList
        items={items}
        products={[apps, devices]}
        show={show}
        product={product}
      />,
    ),
  );
}

// The titles of the rows that show: a folded group's rows are hidden.
const titles = () =>
  [...container.querySelectorAll(".item .title")]
    .filter((e) => !e.closest("[hidden]"))
    .map((e) => e.textContent);
const groupNames = () =>
  [...container.querySelectorAll(".group-head button")].map(
    (button) =>
      button.querySelector("span:not(.mark):not(.tally)")?.textContent,
  );
function radio(name: string, value: string) {
  return container.querySelector<HTMLInputElement>(
    `input[name="${name}"][value="${value}"]`,
  )!;
}

it("shows what's coming under All, and keeps what's done for Done", () => {
  render();
  expect(groupNames()).toEqual(["In progress", "In planning", "Backlog"]);
  expect(titles()).toEqual([
    "Example in progress",
    "Example in planning",
    "Example in the backlog",
  ]);

  const done = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Done",
  )!;
  act(() => done.click());
  expect(radio("status", "done").checked).toBe(true);
  expect(groupNames()).toEqual(["December 2026", "November 2026"]);
  // The latest month is open; the one before it is folded.
  expect(titles()).toEqual(["Example done"]);
  expect(window.location.search).toBe("?status=done");
});

it("narrows both lists to one product, and counts each filter within the other", () => {
  render();
  act(() => radio("product", "Devices").click());
  expect(titles()).toEqual(["Example in planning"]);
  expect(container.textContent).toContain(
    "Nothing in progress for Devices right now.",
  );
  const count = (name: string, value: string) =>
    radio(name, value).parentElement!.querySelector(".tally")!.textContent;
  expect(count("status", "all")).toBe("1");
  expect(count("status", "done")).toBe("1");

  act(() => radio("status", "done").click());
  expect(titles()).toEqual(["Example done"]);
  expect(count("product", "")).toBe("2");
  expect(count("product", "Apps")).toBe("1");
  expect(window.location.search).toBe("?status=done&product=Devices");

  act(() => radio("product", "").click());
  expect(window.location.search).toBe("?status=done");
});

it("folds a group and opens it again", () => {
  render();
  const head =
    container.querySelector<HTMLButtonElement>(".group-head button")!;
  expect(head.getAttribute("aria-expanded")).toBe("true");
  act(() => head.click());
  expect(head.getAttribute("aria-expanded")).toBe("false");
  expect(titles()).not.toContain("Example in progress");
  act(() => head.click());
  expect(titles()).toContain("Example in progress");
});

it("says when nothing is done for a product", () => {
  act(() =>
    root.render(
      <RoadmapList
        items={items.filter((item) => item.status !== "done")}
        products={[apps, devices]}
        show="done"
        product="Apps"
      />,
    ),
  );
  expect(container.querySelector(".roadmap-empty")?.textContent).toBe(
    "Nothing done for Apps yet.",
  );
});
