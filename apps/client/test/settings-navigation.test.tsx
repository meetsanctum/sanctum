// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";

import type { Route } from "../src/apps";
import { useSettingsNavigation } from "../src/settings-navigation";
import { appSettingsPage, settingsApp } from "../src/system-apps";
import { moods } from "./home-shell-fixtures";

it("replaces the route stack with the Settings overview", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  const routes: Route[] = [
    { app: moods.id, page: "main", params: {} },
    { app: settingsApp.id, page: appSettingsPage, params: { id: moods.id } },
  ];
  const show = vi.fn();
  function OpenSettings() {
    const { openSettings } = useSettingsNavigation(routes, show, [moods]);
    return <button onClick={openSettings}>Settings</button>;
  }

  await act(async () => root.render(<OpenSettings />));
  await act(async () => container.querySelector("button")!.click());

  expect(show).toHaveBeenCalledExactlyOnceWith([
    { app: settingsApp.id, page: "main", params: {} },
  ]);
});
