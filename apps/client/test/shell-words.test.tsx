// @vitest-environment jsdom
import type { AppInfo } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConnectionVeil } from "../src/connection-veil";
import { connectionWords } from "../src/connection-words";
import { PageDoesntMatch } from "../src/page-mismatch";
import type { StoredHost } from "../src/shell";
import { shellWords } from "../src/shell-words";

// The shell around pages and the connection veil: German words every
// entry, and their screens say it with their language marked.

// Words German writes as English does: a field's name.
const sameInBoth = ["Name"];

describe("the shell's words", () => {
  it("are all in German", () => {
    expect(
      untranslatedEntries(shellWords.en, shellWords.de, sameInBoth),
    ).toEqual([]);
    expect(untranslatedEntries(connectionWords.en, connectionWords.de)).toEqual(
      [],
    );
  });
});

describe("the shell in German", () => {
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const show = (element: ReactElement) =>
    act(async () =>
      root.render(<LanguageProvider language="de">{element}</LanguageProvider>),
    );

  const home = {
    hostId: "host-1",
    homeId: "home-1",
    name: "Mayas Zuhause",
    url: "https://192.168.1.20:4100",
  } as StoredHost;

  it("says the veil's state", async () => {
    await show(
      <ConnectionVeil state="off" host={home} onForgotten={() => {}} />,
    );

    const veil = document.querySelector(".veil");
    expect(veil?.getAttribute("lang")).toBe("de");
    expect(veil?.textContent).toContain("Sanctum ist aus");
    expect(veil?.textContent).toContain(
      "Um es wieder zu starten, zieh den Stecker und steck ihn wieder ein.",
    );
    expect(veil?.querySelector("button")?.textContent).toBe(
      "Anderes Zuhause wählen",
    );
  });

  it("says why a page doesn't open", async () => {
    await show(
      <PageDoesntMatch
        app={
          {
            id: "sanctum.example",
            name: "Example",
            version: "1.0.0",
          } as AppInfo
        }
        mismatch={{ needs: "pages" }}
      />,
    );

    const notice = host.querySelector("[lang]");
    expect(notice?.getAttribute("lang")).toBe("de");
    expect(notice?.textContent).toContain(
      "Diese Seite braucht ein Update von Example",
    );
    expect(notice?.textContent).toContain(
      "Was Example zum Zuhause beiträgt, funktioniert weiter.",
    );
  });
});
