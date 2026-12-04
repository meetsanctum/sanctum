// @vitest-environment jsdom
import { useLanguage, useWords } from "@meetsanctum/ui-sdk";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  chooseLanguage,
  followLanguage,
  followStoredLanguage,
  ScreenLanguage,
  showsPseudoLanguage,
} from "../src/language";
import { deferred } from "./deferred";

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
    checksLooks = true,
    Probe: () => string = Selection,
  ) {
    stop = followLanguage(target, checksLooks);
    act(() =>
      root.render(
        createElement(ScreenLanguage, { children: createElement(Probe) }),
      ),
    );
  }

  it("follows the device until the core says its language, then that", () => {
    const at = windowAt({ languages: ["fr-FR", "de-CH"] });
    start(at);
    // French isn't one of Sanctum's languages; German is.
    expect(container.textContent).toBe("de");
    act(() => chooseLanguage("en"));
    expect(container.textContent).toBe("en");
    expect(at.store.get("sanctum.language")).toBe("en");
  });

  it("starts in the language the core last said to this device", () => {
    start(windowAt({ kept: "de", languages: ["en-US"] }));
    expect(container.textContent).toBe("de");
  });

  it("keeps the core's choice if the desktop preference arrives late", async () => {
    const at = windowAt();
    const read = deferred<string>();
    const preferences = {
      get: vi.fn(() => read.promise),
      set: vi.fn(async () => {}),
    };
    Object.assign(at, { sanctumShell: { preferences } });
    start(at, false);
    const restoring = followStoredLanguage();

    act(() => chooseLanguage("en"));
    await act(async () => {
      read.resolve("de");
      await restoring;
    });

    expect(preferences.get).toHaveBeenCalledWith("language");
    expect(preferences.set).toHaveBeenCalledWith("language", "en");
    expect(container.textContent).toBe("en");
    expect(html.lang).toBe("en");
  });

  it("uses the query for language selection where looks are checked", () => {
    start(windowAt({ search: "?language=de" }));
    act(() => chooseLanguage("en"));
    expect(container.textContent).toBe("de");
  });

  it("leaves the query to development and display builds", () => {
    start(windowAt({ search: "?language=de", languages: ["en-GB"] }), false);
    expect(container.textContent).toBe("en");
    act(() => chooseLanguage("de"));
    expect(container.textContent).toBe("de");
  });

  it("marks the document in the language it shows", () => {
    start(windowAt({ languages: ["de-AT"] }));
    expect(html.lang).toBe("de");
    act(() => chooseLanguage("en"));
    expect(html.lang).toBe("en");
  });

  it("writes in the pseudo-language when asked, in development and display builds only", () => {
    start(windowAt({ search: "?language=pseudo" }), false, Copy);
    expect(showsPseudoLanguage()).toBe(false);
    expect(container.textContent).toBe("Lights");
    stop();
    start(
      windowAt({ search: "?language=pseudo", languages: ["de-CH"] }),
      true,
      Copy,
    );
    act(() => chooseLanguage("de"));
    expect(showsPseudoLanguage()).toBe(true);
    expect(container.textContent).toBe("[Łîğĥţš··]");
  });

  it("ignores a language Sanctum doesn't know", () => {
    start(windowAt({ search: "?language=xx", kept: "xx", languages: ["xx"] }));
    expect(container.textContent).toBe("en");
  });
});
