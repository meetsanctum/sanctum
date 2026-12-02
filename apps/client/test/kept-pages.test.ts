import type { AppInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  keptAfter,
  keptAppsAtMost,
  keptForMs,
  nextDropAt,
  withReady,
  type KeptPage,
  type ShownAppPage,
} from "../src/frames/kept-pages";

// Which apps' page frames the shell keeps for a quick trip back.

const example = "sanctum.example";
const second = "sanctum.example-second";
const third = "sanctum.example-third";
const fourth = "sanctum.example-fourth";

const app = (id: string, over: Partial<AppInfo> = {}): AppInfo => ({
  id,
  name: id,
  version: "1.0.0",
  icon: null,
  pages: ["main", "day"],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  ...over,
});
const installed = [example, second, third, fourth].map((id) => app(id));
const main = (id: string): ShownAppPage => ({
  app: id,
  page: "main",
  params: {},
});

/** Shows each page in turn, as each one finishes opening. */
function visit(
  pages: (ShownAppPage | undefined)[],
  from: readonly KeptPage[] = [],
  at = 0,
) {
  let kept = from;
  for (const page of pages) {
    kept = keptAfter(kept, page, installed, at);
    if (page) kept = withReady(kept, page.app, true);
  }
  return kept;
}
const apps = (kept: readonly KeptPage[]) => kept.map((each) => each.app);

describe("kept app pages", () => {
  it("keeps the page left, off screen since it was left", () => {
    const kept = keptAfter(visit([main(example)]), undefined, installed, 10);
    expect(kept).toEqual([
      {
        app: example,
        instance: 0,
        build: "1.0.0:",
        page: "main",
        params: {},
        offSince: 10,
        isReady: true,
      },
    ]);
  });

  it("brings a kept page back on screen, where it stays in its place", () => {
    const away = visit([main(example), main(second), undefined]);
    const back = keptAfter(away, main(example), installed, 20);
    expect(apps(back)).toEqual([example, second]);
    expect(back[0]).toMatchObject({ offSince: undefined, isReady: true });
    expect(back[1]?.offSince).toBe(0);
  });

  it("holds another of its pages when that one comes back", () => {
    const away = visit([main(example), undefined]);
    const day = {
      app: example,
      page: "day",
      params: { date: "today" },
    };
    expect(keptAfter(away, day, installed, 5)).toEqual([
      expect.objectContaining({ ...day, offSince: undefined }),
    ]);
  });

  it("keeps three apps at most, the one on screen included, dropping the one left longest ago", () => {
    expect(keptAppsAtMost).toBe(3);
    let kept = visit([main(example)], [], 1);
    kept = visit([main(second)], kept, 2);
    kept = visit([main(third)], kept, 3);
    expect(apps(kept)).toEqual([example, second, third]);
    kept = visit([main(fourth)], kept, 4);
    expect(apps(kept)).toEqual([second, third, fourth]);
    // One looked at again is the newest once more.
    kept = visit([main(second)], kept, 5);
    kept = visit([main(example)], kept, 6);
    expect(apps(kept)).toEqual([second, fourth, example]);
  });

  it("keeps a page 5 minutes from when it was last on screen", () => {
    const away = visit([main(example), undefined], [], 0);
    expect(nextDropAt(away)).toBe(keptForMs);
    expect(keptAfter(away, undefined, installed, keptForMs - 1)).toBe(away);
    expect(keptAfter(away, undefined, installed, keptForMs)).toEqual([]);
    // Back on screen, its 5 minutes start again when it's left again.
    const again = visit([main(example), undefined], away, keptForMs - 1);
    expect(nextDropAt(again)).toBe(2 * keptForMs - 1);
    expect(nextDropAt(visit([main(example)], away, 1))).toBeUndefined();
  });

  it("doesn't keep a page that hadn't finished opening, or failed", () => {
    const opening = keptAfter([], main(example), installed, 0);
    expect(keptAfter(opening, undefined, installed, 1)).toEqual([]);
    const failed = withReady(visit([main(example)]), example, false);
    expect(keptAfter(failed, undefined, installed, 1)).toEqual([]);
    // Off screen, a page that fails is dropped too.
    const away = visit([main(example), undefined]);
    expect(
      keptAfter(withReady(away, example, false), undefined, installed, 1),
    ).toEqual([]);
  });

  it("drops a kept page when its app updates, stops, is turned off or goes", () => {
    const away = visit([main(example), undefined]);
    const after = (weather: AppInfo | undefined) =>
      keptAfter(away, undefined, weather ? [weather] : [], 1);
    expect(after(app(example))).toBe(away);
    expect(after(app(example, { version: "1.1.0" }))).toEqual([]);
    expect(after(app(example, { build: "1.0.0+abc" }))).toEqual([]);
    expect(after(app(example, { state: "stopped" }))).toEqual([]);
    expect(after(app(example, { state: "off" }))).toEqual([]);
    expect(after(app(example, { pages: ["day"] }))).toEqual([]);
    expect(after(undefined)).toEqual([]);
  });

  it("follows the app on screen to its new build, which opens it again", () => {
    const shown = visit([main(example)]);
    const updated = [app(example, { version: "1.1.0" })];
    const now = keptAfter(shown, main(example), updated, 1);
    expect(now[0]?.build).toBe("1.1.0:");
    // Its frame opens again and says when it's ready: left before, it goes.
    const opening = withReady(now, example, false);
    expect(keptAfter(opening, undefined, updated, 2)).toEqual([]);
    const opened = withReady(opening, example, true);
    expect(keptAfter(opened, undefined, updated, 2)).toHaveLength(1);
  });

  it("changes nothing where nothing changed", () => {
    const shown = visit([main(example)]);
    expect(keptAfter(shown, main(example), installed, 1)).toBe(shown);
    expect(withReady(shown, example, true)).toBe(shown);
    expect(keptAfter([], undefined, installed, 1)).toEqual([]);
  });
});
