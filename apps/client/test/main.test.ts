// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { deferred } from "./deferred";

const { render } = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("react-dom/client", () => ({ createRoot: () => ({ render }) }));
vi.mock("../src/App", () => ({ App: () => null }));
vi.mock("../src/drawing", () => ({ followStoredDrawing: async () => {} }));
vi.mock("../src/module-reload", () => ({ reloadOnFailedImports: () => {} }));

it.each([
  ["development", true, "reduced"],
  ["display", false, "reduced"],
  ["production", false, undefined],
] as const)(
  "applies address overrides for the %s client as configured",
  async (mode, dev, effects) => {
    vi.resetModules();
    vi.stubEnv("MODE", mode);
    vi.stubEnv("DEV", dev);
    const address = location.href;
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    history.replaceState(null, "", "?effects=reduced");
    render.mockImplementation(() => {
      expect(document.documentElement.dataset.effects).toBe(effects);
    });

    try {
      await import("../src/main");
      expect(render).toHaveBeenCalledOnce();
    } finally {
      render.mockReset();
      vi.unstubAllEnvs();
      delete document.documentElement.dataset.effects;
      history.replaceState(null, "", address);
      root.remove();
    }
  },
);

it("renders when the desktop language preference is slow and applies it when it arrives", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const preferred = vi
    .spyOn(navigator, "languages", "get")
    .mockReturnValue(["en-US"]);
  const html = document.documentElement;
  const original = html.lang;
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  const read = deferred<string>();
  vi.stubGlobal("sanctumShell", { preferences: { get: () => read.promise } });
  const rendered: string[] = [];
  render.mockImplementation(() => rendered.push(html.lang));

  try {
    await import("../src/main");
    await vi.advanceTimersByTimeAsync(149);
    expect(rendered).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(rendered).toEqual(["en"]);

    read.resolve("de");
    await vi.advanceTimersByTimeAsync(0);
    expect(html.lang).toBe("de");
    expect(rendered).toEqual(["en"]);
  } finally {
    render.mockReset();
    preferred.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    html.lang = original;
    root.remove();
  }
});

it.each([
  { source: "browser storage", stored: "de", languages: ["en-US"] },
  { source: "browser locale", stored: null, languages: ["de-CH"] },
  { source: "desktop preferences", stored: null, languages: ["en-US"] },
])(
  "marks the production document German before rendering using $source",
  async ({ source, stored, languages }) => {
    vi.resetModules();
    vi.stubEnv("MODE", "production");
    vi.stubEnv("DEV", false);
    const preferred = vi
      .spyOn(navigator, "languages", "get")
      .mockReturnValue(languages);
    const address = location.href;
    const html = document.documentElement;
    const original = html.lang;
    html.lang = "en";
    history.replaceState(null, "", "?language=en");
    const key = "sanctum.language";
    if (stored) localStorage.setItem(key, stored);
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    const read = deferred<string>();
    if (source === "desktop preferences") {
      vi.stubGlobal("sanctumShell", {
        preferences: { get: () => read.promise },
      });
    }
    const rendered: string[] = [];
    render.mockImplementation(() => rendered.push(html.lang));

    try {
      await import("../src/main");
      if (source === "desktop preferences") {
        expect(rendered).toEqual([]);
        read.resolve("de");
      }
      await vi.waitFor(() => expect(rendered).toEqual(["de"]));
    } finally {
      render.mockReset();
      preferred.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      localStorage.removeItem(key);
      history.replaceState(null, "", address);
      html.lang = original;
      root.remove();
    }
  },
);
