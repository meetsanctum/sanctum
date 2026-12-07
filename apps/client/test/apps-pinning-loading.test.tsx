// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppsPage } from "../src/apps-page";

const gridLoad = vi.hoisted(() => {
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { ready, finish };
});
vi.mock("../src/pinned-apps-grid", async (original) => {
  await gridLoad.ready;
  return original();
});

let root: Root;
let container: HTMLDivElement;
const names = () =>
  [...container.querySelectorAll("li button")].map((button) =>
    button.getAttribute("aria-label"),
  );

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  gridLoad.finish();
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("waits for the drag module before showing focusable pinned apps", async () => {
  await act(async () => {
    root.render(
      <AppsPage
        apps={[
          {
            id: "sanctum.example",
            name: "Example",
            icon: { glyph: "sparkles", color: "ember" },
            onOpen() {},
          },
        ]}
        pins={["sanctum.example"]}
        onPins={() => {}}
      />,
    );
  });
  const pinApps = [...container.querySelectorAll("button")].find(
    (each) => each.textContent === "Pin apps",
  )!;
  await act(async () => pinApps.click());
  expect(container.querySelector("h1")?.textContent).toBe("Apps");
  expect(names()).toEqual(["Example"]);

  await act(async () => {
    gridLoad.finish();
    await import("../src/pinned-apps-grid");
  });
  await vi.waitFor(() => expect(names()).toEqual(["Unpin Example"]));
  const pinned = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Unpin Example"]',
  )!;
  pinned.focus();
  await act(async () => {
    await import("../src/pinned-apps-grid");
  });
  expect(document.activeElement).toBe(pinned);
});
