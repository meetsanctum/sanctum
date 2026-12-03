// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import type { AgentInfo } from "@meetsanctum/auth-protocol";
import { createLiveFeed, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AddAgent } from "../src/agents/add-agent";
import { de } from "../src/agents/agents-words.de";
import { en } from "../src/agents/agents-words.en";
import { CanUsePage } from "../src/agents/can-use-page";
import {
  agentDetail,
  missingWords,
  onCount,
  turnOnWords,
} from "../src/agents/sentences";
import { coreJson } from "../src/core-fetch";
import { problemLines } from "./problem-lines";
import { canUseWith, example } from "./settings-agents-fixtures";

// AI agents in German: every entry worded, what the helpers say, and What
// AI agents can use marked as German.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const clock = homeClock({
  timeZone: "Europe/Zurich",
  hourCycle: "24h",
  language: "de",
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(coreJson).mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (button) => button.textContent === name,
  )!;

it("words every entry in German", () => {
  expect(untranslatedEntries(en, de)).toEqual([]);
});

it("says who added an agent, what an item needs and what it asks in German", () => {
  const codex: AgentInfo = {
    id: "codex",
    name: "Codex",
    platform: "macos",
    addedBy: { kind: "client", id: "tablet", name: "Küchentablet" },
    createdAt: "2026-11-20T09:15:00Z",
    lastSeenAt: null,
  };
  const again = { ...codex, id: "again", createdAt: "2026-11-21T09:15:00Z" };
  expect(agentDetail("de", clock, codex, [codex, again])).toBe(
    "Am 20. Nov. um 10:15 von Küchentablet aus hinzugefügt · Nie gesehen",
  );
  const offers = canUseWith({ "example.scene": false }).offers;
  expect(
    missingWords(
      "de",
      { ...offers[1]!, missing: ["example.scene", "devices.control:switch"] },
      offers,
    )?.text,
  ).toBe(
    "Braucht Scenes in each room und Deine Schalter steuern, was für KI-Agenten aus ist",
  );
  expect(turnOnWords("de", "people.read")).toEqual({
    title: "Sollen KI-Agenten sehen, wer hier wohnt?",
    description:
      "Damit bekommen KI-Agenten die Namen der Personen, die hier wohnen. KI-Agenten können, was sie lesen, an das Unternehmen weitergeben, das sie betreibt.",
  });
  expect(onCount("de", offers)).toBe("1 von 3 an");
});

const live = createLiveFeed();

async function showCanUse(language: "en" | "de" = "de") {
  await act(async () =>
    root.render(
      <LanguageProvider language={language}>
        <CanUsePage
          apps={[example]}
          live={live}
          onOpenApp={() => undefined}
          onDone={() => undefined}
        />
      </LanguageProvider>,
    ),
  );
}

it("shows what AI agents can use in German", async () => {
  vi.mocked(coreJson).mockResolvedValue(canUseWith() as never);
  await showCanUse();
  const home = container.querySelector('[aria-labelledby="settings-ai-home"]')!;
  expect(home.closest("[lang]")!.getAttribute("lang")).toBe("de");
  expect(home.textContent).toContain("Deine Räume sehen");
  expect(home.textContent).toContain("Immer an");
  expect(container.textContent).toContain("Dein Zuhause");
  expect(container.textContent).toContain("Was verrät, wer zu Hause ist");
  expect(container.textContent).toContain("Example2 von 3 an");
});

it("explains a permissions load failure in German and retries", async () => {
  vi.mocked(coreJson)
    .mockRejectedValueOnce(new Error("Disconnected"))
    .mockResolvedValue(canUseWith() as never);
  await showCanUse();
  const alert = () => container.querySelector("[role=alert]");
  expect(problemLines(alert())).toEqual([
    "Was KI-Agenten nutzen dürfen, wurde nicht geladen",
    "Sanctum hat nicht geantwortet. Prüf, ob es eingeschaltet ist, und versuch es dann noch einmal.",
  ]);
  await act(async () => button("Erneut versuchen").click());
  expect(alert()).toBeNull();
  expect(container.textContent).toContain("Deine Räume sehen");
});

it("updates a failed permission change when the screen language changes", async () => {
  vi.mocked(coreJson).mockResolvedValue(canUseWith() as never);
  await showCanUse("en");
  vi.mocked(coreJson).mockRejectedValueOnce(new Error("Disconnected"));
  const control = container.querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="Control your lights"]',
  )!;
  await act(async () => control.click());
  const alert = () => problemLines(container.querySelector("[role=alert]"));
  expect(alert()[0]).toContain("Control your lights");
  await showCanUse();
  expect(alert()).toEqual([
    "Es ließ sich nicht bestätigen, dass „Deine Lichter steuern“ ausgeschaltet wurde",
    "Sanctum hat nicht geantwortet. Prüf, ob es eingeschaltet ist, und versuch es dann noch einmal.",
  ]);
});

it("shows and copies the German setup prompt with the issued code", async () => {
  const code = "sanctum:abc";
  vi.mocked(coreJson).mockResolvedValueOnce({
    setupId: "setup-1",
    code,
    expiresAt: "2026-11-22T12:10:00Z",
  } as never);
  const writeText = vi.fn(async (_text: string) => {});
  vi.stubGlobal("navigator", {
    userAgent: navigator.userAgent,
    clipboard: { writeText },
  });
  await act(async () =>
    root.render(
      <LanguageProvider language="de">
        <AddAgent
          open
          apps={[example]}
          canUse={canUseWith()}
          hasPermissionsFailed={false}
          onOpenChange={() => {}}
          onCloseAutoFocus={() => {}}
          onConnected={() => {}}
        />
      </LanguageProvider>,
    ),
  );
  const dialog = document.querySelector("[role=dialog]")!;
  const name = dialog.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "Example");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Weiter").click());
  const prompt = [...dialog.querySelectorAll("p")].find((line) =>
    line.textContent?.startsWith("Verbinde dich mit meinem Sanctum-Zuhause."),
  )?.textContent;
  expect(prompt).toMatch(
    /^Verbinde dich mit meinem Sanctum-Zuhause\. Führe `npx .* connect sanctum:abc` aus/,
  );
  await act(async () => button("Prompt kopieren").click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(prompt);
});
