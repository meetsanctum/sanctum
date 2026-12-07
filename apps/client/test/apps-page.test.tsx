// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppsPage, type ListedApp } from "../src/apps-page";

const opened: string[] = [];
const apps: ListedApp[] = [
  {
    id: "sanctum.moods",
    name: "Moods",
    icon: { glyph: "sparkles", color: "ember" },
    onOpen: () => opened.push("sanctum.moods"),
  },
  {
    id: "sanctum.example",
    name: "Example",
    icon: { glyph: "list-checks", color: "sky" },
    onOpen: () => opened.push("sanctum.example"),
  },
];

let root: Root;
let container: HTMLDivElement;
async function render(element: React.ReactNode) {
  await act(async () => root.render(element));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  opened.length = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Apps", () => {
  let pins: string[] = [];
  async function showApps(current: string[] = []) {
    pins = current;
    await render(
      <AppsPage
        apps={apps}
        pins={pins}
        onPins={(next) => {
          pins = next;
          void showApps(next);
        }}
      />,
    );
  }
  const names = () =>
    [...container.querySelectorAll("main li button, li button")].map((each) =>
      each.getAttribute("aria-label"),
    );

  async function type(value: string) {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search apps"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("lists every app it is given and opens the one pressed", async () => {
    await showApps();
    expect(container.querySelector("h1")?.textContent).toBe("Apps");
    expect(names()).toEqual(["Moods", "Example"]);
    await act(async () =>
      container.querySelector<HTMLButtonElement>("li button")!.click(),
    );
    expect(opened).toEqual(["sanctum.moods"]);
  });

  it("searches as you type, and says what found nothing", async () => {
    await showApps();
    await type("exa");
    expect(names()).toEqual(["Example"]);
    await type("  zzz ");
    expect(names()).toEqual([]);
    expect(container.textContent).toContain("No apps match “zzz”.");
  });

  it("pins and unpins with Pin apps, the pinned first in their order, until Done", async () => {
    await showApps(["sanctum.example"]);
    const pinApps = [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Pin apps",
    )!;
    await act(async () => pinApps.click());
    await vi.waitFor(() =>
      expect(container.querySelector("h1")?.textContent).toBe("Pin apps"),
    );
    expect(
      [...container.querySelectorAll("h2")].map((each) => each.textContent),
    ).toEqual(["Pinned", "Not pinned"]);
    expect(names()).toEqual(["Unpin Example", "Pin Moods"]);

    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Pin Moods"]')!
        .click(),
    );
    expect(pins).toEqual(["sanctum.example", "sanctum.moods"]);
    expect(names()).toEqual(["Unpin Example", "Unpin Moods"]);
    expect(container.textContent).toContain("Every app is pinned.");

    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Unpin Example"]')!
        .click(),
    );
    expect(pins).toEqual(["sanctum.moods"]);

    const done = [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Done",
    )!;
    await act(async () => done.click());
    expect(container.querySelector("h1")?.textContent).toBe("Apps");
    expect(opened).toEqual([]);
  });

  it("moves a pinned app with the arrow keys, saying where it went, and keeps others' pins after them", async () => {
    await showApps(["sanctum.example", "sanctum.moods", "sanctum.gone"]);
    await act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((each) => each.textContent === "Pin apps")!
        .click(),
    );
    const unpin = (name: string) =>
      container.querySelector<HTMLButtonElement>(
        `button[aria-label="Unpin ${name}"]`,
      )!;
    // Pinning waits for the drag code to load.
    await vi.waitFor(() =>
      expect(unpin("Example").getAttribute("aria-describedby")).toBeTruthy(),
    );
    const description = container.querySelector(
      `[id="${unpin("Example").getAttribute("aria-describedby")}"]`,
    );
    expect(description?.textContent).toBe("Arrow keys move it.");
    expect(unpin("Example").hasAttribute("aria-roledescription")).toBe(false);
    expect(unpin("Example").hasAttribute("aria-pressed")).toBe(false);

    const key = async (name: string, value: string) => {
      const button = unpin(name);
      button.focus();
      await act(async () =>
        button.dispatchEvent(
          new KeyboardEvent("keydown", { key: value, bubbles: true }),
        ),
      );
    };
    await key("Example", "ArrowLeft");
    expect(pins).toEqual(["sanctum.example", "sanctum.moods", "sanctum.gone"]);

    await key("Example", "ArrowRight");
    expect(pins).toEqual(["sanctum.moods", "sanctum.example", "sanctum.gone"]);
    expect(names()).toEqual(["Unpin Moods", "Unpin Example"]);
    expect(document.activeElement).toBe(unpin("Example"));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Example, 2 of 2",
    );

    await key("Example", "ArrowUp");
    expect(pins).toEqual(["sanctum.example", "sanctum.moods", "sanctum.gone"]);

    // A press still unpins it.
    await act(async () => unpin("Moods").click());
    expect(pins).toEqual(["sanctum.example", "sanctum.gone"]);
  });

  it("waits for the household's pins before pinning", async () => {
    await render(<AppsPage apps={apps} pins={undefined} onPins={() => {}} />);
    const pinApps = [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Pin apps",
    )!;
    expect(pinApps.disabled).toBe(true);
  });
});
