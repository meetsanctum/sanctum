// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { productName } from "../../client/src/brand";
import { docsUrl, redditUrl, repositoryUrl, xUrl } from "../src/site";
import { SiteFooter } from "../src/app/site-footer";

// The end of every page: a card for each place to follow, the footer's
// columns and its last line.

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SiteFooter />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const links = (selector: string) =>
  [...container.querySelectorAll<HTMLAnchorElement>(selector)].map((a) => [
    a.textContent,
    a.getAttribute("href"),
  ]);

it("gives Reddit, X and GitHub a card each, with their handles", () => {
  expect(links(".places a")).toEqual([
    ["Redditr/meetsanctumAsk questions and share your home.", redditUrl],
    ["X@meetsanctumNews as it ships.", xUrl],
    [
      "GitHubmeetsanctum/sanctumThe source, releases and issues.",
      repositoryUrl,
    ],
  ]);
});

it("names each column, and lists the places to follow in Community", () => {
  const columns = [...container.querySelectorAll(".site-footer nav")].map(
    (nav) => ({
      name: nav.querySelector(`#${nav.getAttribute("aria-labelledby")}`)
        ?.textContent,
      links: [...nav.querySelectorAll("a")].map((a) => a.textContent),
    }),
  );
  expect(columns).toEqual([
    {
      name: productName,
      links: ["Home", "Roadmap", "How to install", "Releases"],
    },
    {
      name: "Learn",
      links: ["Docs", "Devices by app", "AI agents", "Troubleshooting"],
    },
    {
      name: "Community",
      links: ["Reddit", "X", "GitHub", "Report a problem"],
    },
  ]);
  expect(links('.site-footer nav a[href^="https://docs."]')).toEqual([
    ["Docs", docsUrl],
    ["Devices by app", `${docsUrl}/devices/by-app/`],
    ["AI agents", `${docsUrl}/ai-agents/`],
    ["Troubleshooting", `${docsUrl}/install/troubleshooting/`],
  ]);
});

it("leads to the waitlist, and ends with the repository's papers", () => {
  expect(links(".brand .outline")).toEqual([
    ["Join the waitlist", "/#waitlist"],
  ]);
  expect(container.querySelector(".foot")!.textContent).toContain(
    `© 2026 ${productName}`,
  );
  expect(links(".foot a")).toEqual([
    ["Licences", `${repositoryUrl}#licences`],
    ["Trademarks", `${repositoryUrl}/blob/main/TRADEMARKS.md`],
    ["Security", `${repositoryUrl}/blob/main/SECURITY.md`],
  ]);
});

it("keeps Join the waitlist on a page with a form of its own", () => {
  act(() => root.render(<SiteFooter ownWaitlist />));
  expect(links(".brand .outline")).toEqual([
    ["Join the waitlist", "#waitlist"],
  ]);
});
