import type { AppInfo } from "@meetsanctum/app-sdk";
import type { PageParams } from "@meetsanctum/ui-sdk";

import { looksRunning } from "../app-state";

// Which apps' page frames the shell keeps, for a quick trip away and back:
// to an app's settings, or Home to turn off a light. One frame per app,
// holding the page it last showed; at most three, the one on screen
// included, and none longer than 5 minutes off screen. A frame goes when
// its app updates, stops or goes, and one that hadn't finished opening, or
// failed, isn't kept. Each window keeps its own, so a shared screen and a
// person's see the same: a kept page comes back faster, never different.

export const keptAppsAtMost = 3;
export const keptForMs = 5 * 60_000;

export type KeptPage = {
  /** Distinguishes a replacement from the frame it evicts in the same render. */
  instance: number;
  /** The app's version and build the frame opened with. */
  build: string;
  /** When it went off screen; none while it's on screen. */
  offSince?: number;
  /** Whether its page has finished opening. */
  isReady: boolean;
} & ShownAppPage;

export type ShownAppPage = {
  app: string;
  page: string;
  params: PageParams;
  routeDepth: number;
};

export const buildOf = (app: AppInfo) => `${app.version}:${app.build ?? ""}`;

/**
 * The frames kept once `shown` is on screen, in the order they were first
 * kept, which stays the same: a frame moved in the page loads again. The
 * same array where nothing changes.
 */
export function keptAfter(
  kept: readonly KeptPage[],
  shown: ShownAppPage | undefined,
  installed: readonly AppInfo[],
  now: number,
): readonly KeptPage[] {
  let next: KeptPage[] = [];
  let changed = false;
  for (const each of kept) {
    const app = installed.find((info) => info.id === each.app);
    if (each.offSince !== undefined && now - each.offSince >= keptForMs) {
      changed = true;
      continue;
    }
    if (each.app === shown?.app) {
      // On screen, it opens again by itself when its app updates.
      const build = app ? buildOf(app) : each.build;
      const opensAgain =
        pageKey(each) !== pageKey(shown) || each.build !== build;
      const differs = opensAgain || each.offSince !== undefined;
      next.push(
        differs
          ? {
              ...each,
              ...shown,
              build,
              offSince: undefined,
              isReady: !opensAgain && each.isReady,
            }
          : each,
      );
      changed ||= differs;
      continue;
    }
    const offSince = each.offSince ?? now;
    const isGone =
      !each.isReady ||
      !app ||
      !looksRunning(app) ||
      buildOf(app) !== each.build ||
      !app.pages.includes(each.page);
    if (isGone) {
      changed = true;
      continue;
    }
    if (each.offSince === undefined) changed = true;
    next.push(each.offSince === undefined ? { ...each, offSince } : each);
  }
  if (shown && !next.some((each) => each.app === shown.app)) {
    const app = installed.find((info) => info.id === shown.app);
    if (app) {
      const previous = kept.find((each) => each.app === shown.app);
      next.push({
        ...shown,
        instance: (previous?.instance ?? -1) + 1,
        build: buildOf(app),
        isReady: false,
      });
      changed = true;
    }
  }
  // Past the limit, those off screen longest go first.
  while (next.length > keptAppsAtMost) {
    const oldest = next
      .filter((each) => each.offSince !== undefined)
      .sort((a, b) => a.offSince! - b.offSince!)[0];
    if (!oldest) break;
    next = next.filter((each) => each !== oldest);
    changed = true;
  }
  return changed ? next : kept;
}

/** When the next kept frame's 5 minutes are up, if any is off screen. */
export function nextDropAt(kept: readonly KeptPage[]) {
  const times = kept.flatMap((each) =>
    each.offSince === undefined ? [] : [each.offSince + keptForMs],
  );
  return times.length ? Math.min(...times) : undefined;
}

/** Says whether a frame has finished opening, as its page tells. */
export function withReady(
  kept: readonly KeptPage[],
  app: string,
  isReady: boolean,
): readonly KeptPage[] {
  return kept.some((each) => each.app === app && each.isReady !== isReady)
    ? kept.map((each) => (each.app === app ? { ...each, isReady } : each))
    : kept;
}

/** What tells a frame which page to show: it changes only with the page. */
export const pageKey = (page: ShownAppPage) =>
  JSON.stringify([page.routeDepth, page.page, page.params]);
