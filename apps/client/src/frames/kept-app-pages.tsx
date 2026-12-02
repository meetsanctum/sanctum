import type { AppInfo } from "@meetsanctum/app-sdk";
import { useEffect, useState, type ReactNode } from "react";

import type { HostedApp } from "../apps";
import {
  keptAfter,
  nextDropAt,
  withReady,
  type KeptPage,
  type ShownAppPage,
} from "./kept-pages";

// The frames of the apps' pages the shell keeps (kept-pages.ts): the one on
// screen, and the others hidden where they stand. Each keeps its place
// among them, since a frame moved in the page loads again, and all go when
// the home moves to another address.

export function KeptAppPages(props: {
  /** The app's page on screen, where it's one drawn in a frame. */
  shown: ShownAppPage | undefined;
  apps: readonly HostedApp[];
  installed: readonly AppInfo[];
  hostUrl: string;
  children: (page: {
    app: HostedApp;
    kept: KeptPage;
    isShown: boolean;
    onReady: (isReady: boolean) => void;
  }) => ReactNode;
}) {
  const { shown, installed, hostUrl } = props;
  const [state, setState] = useState<{
    hostUrl: string;
    kept: readonly KeptPage[];
  }>({ hostUrl, kept: [] });
  // A kept frame's 5 minutes, counted again when one is up.
  const [, setTick] = useState(0);
  const before = state.hostUrl === hostUrl ? state.kept : [];
  const kept = keptAfter(before, shown, installed, Date.now());
  if (kept !== state.kept || state.hostUrl !== hostUrl) {
    setState({ hostUrl, kept });
  }

  useEffect(() => {
    const at = nextDropAt(kept);
    if (at === undefined) return;
    const later = setTimeout(
      () => setTick((each) => each + 1),
      Math.max(0, at - Date.now()),
    );
    return () => clearTimeout(later);
  }, [kept]);

  return kept.map((each) => {
    const app = props.apps.find((hosted) => hosted.info.id === each.app);
    if (!app) return null;
    const isShown = each.app === shown?.app;
    return (
      <div
        key={JSON.stringify([hostUrl, each.app, each.instance])}
        className={isShown ? "contents" : "hidden"}
      >
        {props.children({
          app,
          kept: each,
          isShown,
          onReady: (isReady) =>
            setState((now) => {
              const next = withReady(now.kept, each.app, isReady);
              return next === now.kept ? now : { ...now, kept: next };
            }),
        })}
      </div>
    );
  });
}
