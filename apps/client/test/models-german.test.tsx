// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Dialog, DialogContent } from "../src/components/ui/dialog";
import { ModelPicker } from "../src/models/model-picker";
import {
  checkLine,
  placeDetail,
  problemText,
  sizeText,
  sourceDetail,
  sourceName,
} from "../src/models/sentences";
import { factsText, SourceCheck } from "../src/models/source-check";
import { TokensUsed } from "../src/models/usage";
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

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const show = (children: ReactNode, language: "en" | "de" = "de") =>
  act(async () =>
    root.render(
      <LanguageProvider language={language}>{children}</LanguageProvider>,
    ),
  );

it("words every entry in German", () => {
  // A source's line joins Local or Cloud and its detail. Ollama keeps its
  // name in German, and Cloud is German too.
  expect(
    untranslatedEntries(en, de, [
      "7 · 8",
      "Ollama",
      "Computer",
      "Apps",
      "Cloud",
    ]),
  ).toEqual([]);
});

it("says where a source runs and how its check went in German", () => {
  expect(sourceName("de", mac)).toBe("Qwen3 8B auf Office Mac");
  expect(sourceName("de", router)).toBe("OpenAI: GPT-5 Mini mit OpenRouter");
  expect(sourceDetail("de", router)).toBe("Schlüssel endet auf 4f2a");
  expect(
    sourceName("de", { ...mac, computer: undefined, address: undefined }),
  ).toBe("Qwen3 8B auf einem Computer");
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
  await show(
    <Dialog open>
      <DialogContent>
        <SourceCheck
          source={{ ...mac, inUse: false }}
          inUse={router}
          onClose={() => {}}
          onChanged={() => {}}
        />
      </DialogContent>
    </Dialog>,
  );
  const status = document.querySelector<HTMLElement>('[role="status"]')!;
  expect(status.closest("[lang]")?.getAttribute("lang")).toBe("de");
  expect(status.textContent).toContain("Qwen3 8B ist bereit");
  expect(status.textContent).toContain(
    "Dein Zuhause verwendet weiterhin GPT-5 Mini mit OpenRouter.",
  );
  expect(document.body.textContent).toContain("Zu Qwen3 8B wechseln");
});

it("updates the completed step when the screen language changes during a check", async () => {
  const check = (
    <Dialog open>
      <DialogContent>
        <SourceCheck
          source={{ ...mac, checking: true }}
          inUse={undefined}
          done="addedToSources"
          onClose={() => {}}
          onChanged={() => {}}
        />
      </DialogContent>
    </Dialog>
  );
  await show(check, "en");
  const status = document.querySelector('[role="status"]')!;
  expect(status.textContent).toContain("Added to your sources");
  await show(check, "de");
  expect(status.textContent).toContain("Zu deinen Quellen hinzugefügt");
  expect(status.textContent).not.toContain("Added to your sources");
});

it("reads daily tokens with the arrow keys and labels the axis in German", async () => {
  vi.stubEnv("TZ", "America/Los_Angeles");
  await show(
    <TokensUsed
      info={{
        sources: [mac],
        apps: [],
        usage: {
          days: ["2026-11-22", "2026-11-23"],
          sources: [{ id: mac.id, tokens: [1250, 3200] }],
          models: [
            {
              id: mac.id,
              model: mac.model,
              modelName: mac.modelName,
              tokens: [1250, 3200],
            },
          ],
          apps: [],
          checks: [0, 0],
        },
      }}
      installed={[]}
    />,
  );
  const chart = container.querySelector<HTMLElement>(
    '[aria-label^="Verbrauchte Tokens an jedem"]',
  )!;
  expect(chart.parentElement!.textContent).toContain("2,5k");
  const status = () =>
    chart.parentElement!.querySelector('[role="status"]')?.textContent;
  await act(async () => chart.focus());
  expect(status()).toBe("Heute: 3.200");
  await act(async () => {
    chart.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
  });
  expect(status()).toBe("22. Nov.: 1.250");
});

it("marks the model picker popup as German and names its search in German", async () => {
  Element.prototype.scrollIntoView ??= () => {};
  await show(
    <Dialog open>
      <DialogContent>
        <ModelPicker
          models={[{ id: mac.model, name: mac.modelName }]}
          value=""
          onChange={() => {}}
        />
      </DialogContent>
    </Dialog>,
  );
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[data-slot="popover-trigger"]',
  )!;
  await act(async () => trigger.click());
  const popup = document.querySelector('[data-slot="popover-content"]')!;
  expect(trigger.closest("[role=dialog]")!.contains(popup)).toBe(false);
  expect(popup.getAttribute("lang")).toBe("de");
  expect(
    popup.querySelector('[role="combobox"]')?.getAttribute("aria-label"),
  ).toBe("Modelle durchsuchen");
});
