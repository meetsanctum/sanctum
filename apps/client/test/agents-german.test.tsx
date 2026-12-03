// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import type { AgentInfo } from "@meetsanctum/auth-protocol";
import { createLiveFeed, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { promptText } from "../src/agents/add-agent";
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
  expect(promptText("de", "sanctum:abc")).toMatch(
    /^Verbinde dich mit meinem Sanctum-Zuhause\. Führe `npx .* connect sanctum:abc` aus/,
  );
});

it("shows what AI agents can use in German", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(coreJson).mockResolvedValue(canUseWith() as never);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <LanguageProvider language="de">
        <CanUsePage
          apps={[example]}
          live={createLiveFeed()}
          onOpenApp={() => undefined}
          onDone={() => undefined}
        />
      </LanguageProvider>,
    ),
  );
  const home = container.querySelector('[aria-labelledby="settings-ai-home"]')!;
  expect(home.closest("[lang]")!.getAttribute("lang")).toBe("de");
  expect(home.textContent).toContain("Deine Räume sehen");
  expect(home.textContent).toContain("Immer an");
  expect(container.textContent).toContain("Dein Zuhause");
  expect(container.textContent).toContain("Was verrät, wer zu Hause ist");
  expect(container.textContent).toContain("Example2 von 3 an");
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
