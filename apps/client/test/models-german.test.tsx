// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { Dialog, DialogContent } from "../src/components/ui/dialog";
import {
  checkLine,
  placeDetail,
  problemText,
  sizeText,
  sourceDetail,
  sourceName,
} from "../src/models/sentences";
import { factsText, SourceCheck } from "../src/models/source-check";
import { de } from "../src/models/words.de";
import { en } from "../src/models/words.en";
import { mac, router } from "./settings-models-fixtures";

// Settings → AI Models in German: every entry worded, what its helpers say,
// and a check's result.

const clock = homeClock({
  timeZone: "Europe/Zurich",
  hourCycle: "24h",
  language: "de",
});

it("words every entry in German", () => {
  // A place's line joins two sentences; a computer is a computer.
  expect(untranslatedEntries(en, de, ["7 8.", "Computer", "Apps"])).toEqual([]);
});

it("says where a source runs and how its check went in German", () => {
  expect(sourceName("de", mac)).toBe("Qwen3 8B auf Office Mac");
  expect(sourceName("de", router)).toBe("OpenAI: GPT-5 Mini mit OpenRouter");
  expect(sourceDetail("de", router)).toBe("Schlüssel endet auf 4f2a");
  expect(placeDetail("de", "provider")).toBe(
    "OpenRouter, Anthropic oder OpenAI, mit deinem eigenen API-Schlüssel.",
  );
  expect(problemText("de", "key", router)).toBe(
    "OpenRouter hat diesen Schlüssel nicht angenommen. Prüfe ihn in deinem Konto dort.",
  );
  expect(
    checkLine("de", clock, { ...mac, downSince: "2026-11-23T11:02:00Z" })?.text,
  ).toBe(
    "Antwortet seit 12:02 nicht. Prüfe, ob Office Mac eingeschaltet ist und Ollama dort läuft.",
  );
  expect(sizeText("de", 5_200_000_000)).toBe("5,2 GB");
  expect(
    factsText("de", { ...mac.check!, firstWordMs: 1234, tokens: 1500 }),
  ).toBe("Antwort nach 1,2 s · 1.500 Tokens verbraucht");
});

it("shows a check's result in German", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <LanguageProvider language="de">
        <Dialog open>
          <DialogContent>
            <SourceCheck
              source={{ ...mac, inUse: false }}
              inUse={router}
              onClose={() => {}}
              onChanged={() => {}}
            />
          </DialogContent>
        </Dialog>
      </LanguageProvider>,
    ),
  );
  const status = document.querySelector<HTMLElement>('[role="status"]')!;
  expect(status.closest("[lang]")?.getAttribute("lang")).toBe("de");
  expect(status.textContent).toContain("Qwen3 8B ist bereit");
  expect(status.textContent).toContain(
    "Dein Zuhause verwendet weiterhin GPT-5 Mini mit OpenRouter.",
  );
  expect(document.body.textContent).toContain("Zu Qwen3 8B wechseln");
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
