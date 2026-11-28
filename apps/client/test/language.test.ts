// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { chooseHomeLanguage, followLanguage } from "../src/language";

// The screens' language: the home's once the core says it, before then the
// one this device last saw, else the device's own, else English. Production
// builds write English; development and display builds follow it, and
// `?language=` in the address.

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

describe("the screens' language", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    html.lang = "en";
  });

  it("is English in production, whatever the home or the device", () => {
    stop = followLanguage(windowAt({ languages: ["de-CH"] }), false);
    chooseHomeLanguage("de");
    expect(html.lang).toBe("en");
  });

  it("follows the device until the home is known, then the home", () => {
    const at = windowAt({ languages: ["fr-FR", "de-CH"] });
    stop = followLanguage(at, true);
    // French isn't one of Sanctum's languages; German is.
    expect(html.lang).toBe("de");
    chooseHomeLanguage("en");
    expect(html.lang).toBe("en");
    expect(at.store.get("sanctum.language")).toBe("en");
  });

  it("starts in the language this device last saw for its home", () => {
    stop = followLanguage(windowAt({ kept: "de", languages: ["en-US"] }), true);
    expect(html.lang).toBe("de");
  });

  it("writes in the language the address asks for", () => {
    stop = followLanguage(windowAt({ search: "?language=de" }), true);
    chooseHomeLanguage("en");
    expect(html.lang).toBe("de");
  });

  it("ignores a language Sanctum doesn't know", () => {
    stop = followLanguage(
      windowAt({ search: "?language=xx", kept: "xx", languages: ["xx"] }),
      true,
    );
    expect(html.lang).toBe("en");
  });
});
