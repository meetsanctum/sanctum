// @vitest-environment jsdom
import { LanguageProvider, TemperatureUnitProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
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

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/system/status") return piStatus();
    throw new Error(`Unexpected request: ${path}`);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("says System in German", async () => {
  await act(async () => {
    root.render(
      <LanguageProvider language="de">
        <TemperatureUnitProvider unit="celsius">
          <SystemPage
            apps={statusApps}
            core={{ state: "offline" }}
            onUpdating={() => {}}
            onDone={() => {}}
          />
        </TemperatureUnitProvider>
      </LanguageProvider>,
    );
  });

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
  expect(germanProblems(container)).toEqual([]);
});
