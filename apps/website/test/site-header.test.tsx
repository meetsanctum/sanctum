// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { productName } from "../../client/src/brand";
import { repositoryUrl, xUrl } from "../src/site";
import { SiteHeader } from "../src/app/site-header";

// The top bar: the site's pages as segments with the open one chosen, and
// the links elsewhere in a group of their own, in the bar and in its menu.

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ stargazers_count: 1234 })),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(props: Parameters<typeof SiteHeader>[0]) {
  const header = await SiteHeader(props);
  act(() => root.render(header));
}

const names = (selector: string) =>
  [...container.querySelectorAll(selector)].map((e) => e.textContent);

it("chooses the open page in the bar and in the menu", async () => {
  await render({ current: "roadmap" });
  expect(names(".bar > .pages .segment")).toEqual(["Home", "Roadmap", "Docs"]);
  expect(names('.bar > .pages [aria-current="page"]')).toEqual(["Roadmap"]);
  expect(names('.sheet [aria-current="page"]')).toEqual(["Roadmap"]);
});

it("never chooses a link elsewhere, and shows GitHub's stars", async () => {
  await render({ current: "home", overPhoto: true });
  expect(container.querySelector(".bar")!.classList).toContain("over-photo");
  expect(
    container.querySelectorAll('.elsewhere [aria-current="page"]'),
  ).toHaveLength(0);
  expect(container.querySelector(".elsewhere .stars")!.textContent).toBe(
    "1.2Kstars",
  );
});

it("chooses no page on a page of its own", async () => {
  await render({});
  expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  expect(container.querySelector(".bar")!.classList).not.toContain(
    "over-photo",
  );
});

it("keeps GitHub's stars in the link's accessible text", async () => {
  await render({});
  const link = container.querySelector(
    `.elsewhere a[href="${repositoryUrl}"]`,
  )!;
  expect(link.hasAttribute("aria-label")).toBe(false);
  expect(link.hasAttribute("aria-labelledby")).toBe(false);
  expect(link.textContent).toBe("GitHub1.2Kstars");
  expect(
    link.querySelector(".stars")!.closest('[aria-hidden="true"]'),
  ).toBeNull();
});

it("names the X profile in the bar and in the menu", async () => {
  await render({});
  const links = container.querySelectorAll(`a[href="${xUrl}"]`);
  expect(links).toHaveLength(2);
  for (const link of links) {
    expect(link.getAttribute("aria-label")).toBe(`${productName} on X`);
  }
});
