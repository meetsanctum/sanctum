// @vitest-environment jsdom
import { useLanguage, useWords } from "@meetsanctum/ui-sdk";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  chooseLanguage,
  followClientLanguage,
  followLanguage,
  ScreenLanguage,
  showsPseudoLanguage,
} from "../src/language";

const html = document.documentElement;

function windowAt(
  options: { search?: string; languages?: string[]; kept?: string } = {},
) {
  const store = new Map<string, string>();
  if (options.kept) {
    store.set(
      "sanctum.language",
      JSON.stringify({
        client: JSON.stringify(["home", "personal"]),
        language: options.kept,
      }),
    );
  }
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
function signIn(client = "personal") {
  let stop!: () => void;
  act(() => {
    stop = followClientLanguage("home", client);
  });
  return () => act(stop);
}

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
    signIn();
    act(() => chooseLanguage("de"));
    expect(container.textContent).toBe("en");
  });

  it("follows the device until the core says its language, then that", () => {
    const at = windowAt({ languages: ["fr-FR", "de-CH"] });
    start(at);
    signIn();
    // French isn't one of Sanctum's languages; German is.
    expect(container.textContent).toBe("de");
    act(() => chooseLanguage("en"));
    expect(container.textContent).toBe("en");
    expect(JSON.parse(at.store.get("sanctum.language")!)).toMatchObject({
      language: "en",
    });
  });

  it("remembers the core's language only for the same signed-in client", () => {
    start(windowAt({ kept: "de", languages: ["en-US"] }));
    expect(container.textContent).toBe("en");
    const signOut = signIn();
    expect(container.textContent).toBe("de");
    signOut();
    expect(container.textContent).toBe("en");
    signIn("shared");
    expect(container.textContent).toBe("en");
  });

  it("uses the query for language selection and keeps the English document marked English", () => {
    start(windowAt({ search: "?language=de" }));
    signIn();
    act(() => chooseLanguage("en"));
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
    signIn();
    act(() => chooseLanguage("de"));
    expect(showsPseudoLanguage()).toBe(true);
    expect(container.textContent).toBe("[Łîğĥţš··]");
  });

  it("ignores a language Sanctum doesn't know", () => {
    start(windowAt({ search: "?language=xx", kept: "xx", languages: ["xx"] }));
    signIn();
    expect(container.textContent).toBe("en");
  });
});
