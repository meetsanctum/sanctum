// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import Page from "../src/app/roadmap/page";
import { fetchRoadmap } from "../src/roadmap/linear";
import type { Roadmap } from "../src/roadmap/roadmap";

vi.mock("../src/roadmap/linear", () => ({ fetchRoadmap: vi.fn() }));
vi.mock("../src/app/site-header", () => ({ SiteHeader: () => null }));
vi.mock("../src/app/site-footer", () => ({ SiteFooter: () => null }));
vi.mock("../src/app/waitlist-form", () => ({ WaitlistForm: () => null }));

const devices = { name: "Devices", color: "#d9a13b" };
const roadmap: Roadmap = {
  products: [devices],
  items: [
    { id: "a", title: "Coming", status: "progress", products: [devices] },
    {
      id: "b",
      title: "Shipped",
      status: "done",
      products: [devices],
      doneAt: "2026-12-03T10:00:00Z",
    },
  ],
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(fetchRoadmap).mockResolvedValue(roadmap);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it.each([
  { status: "done", product: "Devices" },
  { status: "progress", product: "Devices" },
])("restores the filters from a shared address: %o", async (params) => {
  const page = await Page({ searchParams: Promise.resolve(params) });
  act(() => root.render(page));
  const [status, product] = container.querySelectorAll("select");
  expect(status!.value).toBe(params.status);
  expect(product!.value).toBe(params.product);
  expect(
    container.querySelector<HTMLInputElement>(
      `input[name="status"][value="${params.status}"]`,
    )!.checked,
  ).toBe(true);
  expect(container.querySelector(".item .title")?.textContent).toBe(
    params.status === "done" ? "Shipped" : "Coming",
  );
});

it.each([
  {},
  { status: "unknown", product: "Unknown" },
  { status: ["done", "progress"], product: ["Devices", "Devices"] },
  { status: ["done"], product: ["Devices"] },
])(
  "uses All and all products for missing or invalid filters: %o",
  async (params) => {
    const page = await Page({ searchParams: Promise.resolve(params) });
    act(() => root.render(page));
    const [status, product] = container.querySelectorAll("select");
    expect(status!.value).toBe("all");
    expect(product!.value).toBe("");
    expect(container.querySelector(".item .title")?.textContent).toBe("Coming");
  },
);

it.each([
  {
    params: { status: "done", product: "Unknown" },
    status: "done",
    product: "",
  },
  {
    params: { status: "unknown", product: "Devices" },
    status: "all",
    product: "Devices",
  },
])("keeps a valid filter when the other is invalid: %o", async (test) => {
  const page = await Page({ searchParams: Promise.resolve(test.params) });
  act(() => root.render(page));
  const [status, product] = container.querySelectorAll("select");
  expect(status!.value).toBe(test.status);
  expect(product!.value).toBe(test.product);
});
