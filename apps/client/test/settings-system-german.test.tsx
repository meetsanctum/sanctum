// @vitest-environment jsdom
import {
  HomeTimeZoneProvider,
  LanguageProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import type { CoreStatus } from "../src/core-status";
import { SystemPage } from "../src/settings-status";
import { germanProblems } from "./german-smoke";
import { piStatus, statusApps } from "./system-status-fixtures";

// Settings → System on a German screen: its cards and facts in German,
// marked as German for a screen reader.

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;
const currentVersion = "dev-ed4f70b";
const nextVersion = "dev-a1b2c3d";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    switch (path) {
      case "/api/system/status":
        return piStatus();
      case "/api/system/history":
        return {
          points: [
            {
              at: "2026-11-02T19:15:00Z",
              usage: 0.04,
              celsius: 84,
              memoryUsed: 671_088_640,
            },
          ],
        };
      case "/api/system/update":
        return { version: currentVersion, channel: "dev", update: null };
      case "/api/system/update/versions":
        return {
          channel: "dev",
          versions: [{ version: nextVersion }, { version: currentVersion }],
        };
      case "/api/system/restore":
        return { restore: null };
      case "/api/system/restart":
        throw new CoreError(503, "manager_unavailable");
      default:
        throw new Error(`Unexpected request: ${path}`);
    }
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(
  language: "en" | "de",
  core: CoreStatus = { state: "offline" },
) {
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <HomeTimeZoneProvider timeZone="Europe/Zurich">
          <TemperatureUnitProvider unit="celsius">
            <SystemPage
              apps={statusApps}
              core={core}
              onUpdating={() => {}}
              onDone={() => {}}
            />
          </TemperatureUnitProvider>
        </HomeTimeZoneProvider>
      </LanguageProvider>,
    );
  });
}

const button = (scope: ParentNode, name: string) =>
  [...scope.querySelectorAll("button")].find(
    (each) => each.textContent === name,
  )!;

it("says System in German", async () => {
  await render("de");
  const page = container.querySelector("[lang]");
  expect(page?.getAttribute("lang")).toBe("de");
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    "Alles läuftSpeicher, Arbeitsspeicher, Temperatur und Stromversorgung sind in Ordnung",
  );
  const headings = [...container.querySelectorAll("h2")].map(
    (each) => each.textContent,
  );
  expect(headings).toEqual(
    expect.arrayContaining([
      "Updates",
      "Speicher",
      "Arbeitsspeicher",
      "Letzte 24 Stunden",
      "Netzwerk",
    ]),
  );
  const facts = [...container.querySelectorAll("dt")].map(
    (each) => each.textContent,
  );
  expect(facts).toEqual(
    expect.arrayContaining(["Prozessor", "Netzteil", "Laufzeit", "Verbindung"]),
  );
  expect(container.textContent).toContain("4 Kerne mit 1,8 GHz");
  expect(container.textContent).toContain("WLAN · Signal ausgezeichnet");
  const chartLabels = [
    ...container.querySelectorAll(
      '[aria-labelledby="status-day"] [role="group"]',
    ),
  ].map((chart) => chart.getAttribute("aria-label"));
  expect(chartLabels).toContain(
    "Temperatur in den letzten 24 Stunden. Zu heiß von 20:15 bis 20:20.",
  );
  expect(germanProblems(container)).toEqual([]);
});

it("confirms an update to the selected build in German", async () => {
  await render("de", { state: "online", version: currentVersion });
  await act(async () =>
    button(container, `Auf ${nextVersion} aktualisieren`).click(),
  );

  const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog?.querySelector("h2")?.textContent).toBe(
    `Auf ${nextVersion} aktualisieren?`,
  );
  expect(dialog?.lang).toBe("de");
});

it("translates an open restart failure when the screen language changes", async () => {
  const core = { state: "online", version: currentVersion } as const;
  await render("en", core);
  await act(async () => button(container, "Restart").click());
  const dialog = document.querySelector('[role="dialog"]')!;
  await act(async () => button(dialog, "Restart").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "isn't answering",
  );

  await render("de", core);
  const alert = container.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain("Sanctum wurde nicht neu gestartet");
  expect(alert?.textContent).toContain(
    "Der Updater von Sanctum antwortet nicht.",
  );
});
