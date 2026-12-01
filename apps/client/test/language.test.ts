// @vitest-environment jsdom
import { useLanguage, useWords } from "@meetsanctum/ui-sdk";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  chooseHomeLanguage,
  followLanguage,
  ScreenLanguage,
  showsPseudoLanguage,
} from "../src/language";

const html = document.documentElement;

function windowAt(
  options: { search?: string; languages?: string[]; kept?: string } = {},
) {
  const store = new Map<string, string>();
  if (options.kept) store.set("sanctum.language", options.kept);
  return {
    location: { search: options.search ?? "" },
    navigator: { languages: options.languages ?? ["en-GB"] },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
    document,
    store,
  } as unknown as Window & { store: Map<string, string> };
}

const Selection = () => useLanguage();
const words = { en: { title: "Lights" } };
const Copy = () => useWords(words).words.title;

describe("the selected screen language", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalLang: string;
  let stop = () => {};
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    originalLang = html.lang;
    html.lang = "en";
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    stop();
    html.lang = originalLang;
    vi.unstubAllGlobals();
  });

  function start(
    target: Window,
    allowLanguages = true,
    Probe: () => string = Selection,
  ) {
    stop = followLanguage(target, allowLanguages);
    act(() =>
      root.render(
        createElement(ScreenLanguage, { children: createElement(Probe) }),
      ),
    );
  }

  it("selects English in production despite the query, home and device", () => {
    start(windowAt({ search: "?language=de", languages: ["de-CH"] }), false);
    act(() => chooseHomeLanguage("de"));
    expect(container.textContent).toBe("en");
  });

  it("follows the device until the home is known, then the home", () => {
    const at = windowAt({ languages: ["fr-FR", "de-CH"] });
    start(at);
    // French isn't one of Sanctum's languages; German is.
    expect(container.textContent).toBe("de");
    act(() => chooseHomeLanguage("en"));
    expect(container.textContent).toBe("en");
    expect(at.store.get("sanctum.language")).toBe("en");
  });

  it("starts in the language this device last saw for its home", () => {
    start(windowAt({ kept: "de", languages: ["en-US"] }));
    expect(container.textContent).toBe("de");
  });

  it("uses the query for language selection and keeps the English document marked English", () => {
    start(windowAt({ search: "?language=de" }));
    act(() => chooseHomeLanguage("en"));
    expect(container.textContent).toBe("de");
    expect(html.lang).toBe("en");
  });

  it("writes in the pseudo-language when asked, outside production only", () => {
    start(windowAt({ search: "?language=pseudo" }), false, Copy);
    expect(showsPseudoLanguage()).toBe(false);
    expect(container.textContent).toBe("Lights");
    stop();
    start(
      windowAt({ search: "?language=pseudo", languages: ["de-CH"] }),
      true,
      Copy,
    );
    act(() => chooseHomeLanguage("de"));
    expect(showsPseudoLanguage()).toBe(true);
    expect(container.textContent).toBe("[Łîğĥţš··]");
  });

  it("ignores a language Sanctum doesn't know", () => {
    start(windowAt({ search: "?language=xx", kept: "xx", languages: ["xx"] }));
    expect(container.textContent).toBe("en");
  });
});
