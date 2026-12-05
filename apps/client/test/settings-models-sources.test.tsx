// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { problemLines } from "./problem-lines";
import { mac, now, router } from "./settings-models-fixtures";
import {
  anthropic,
  button,
  chooseModel,
  click,
  enterText,
  labelled,
  live,
  ollamaApp,
  openApp,
  page,
  place,
  selectMenuItem,
  show,
} from "./settings-models-support";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const dialog = () => document.querySelector('[role="dialog"]');

// Each checking step stays on screen for two seconds: tests that finish a
// check move the clock on past them.
function pacedSteps() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

async function finishCheck(id: string, tokens: number) {
  page.sources = page.sources.map((source) =>
    source.id === id
      ? {
          ...source,
          checking: false,
          check: {
            at: now.toISOString(),
            outcome: "answered",
            firstWordMs: 1200,
            tokens,
          },
        }
      : source,
  );
  await act(async () => live.refresh());
  // Asking, then seeing whether it used the tool.
  await act(async () => vi.advanceTimersByTimeAsync(2_000));
  await act(async () => vi.advanceTimersByTimeAsync(2_000));
}

describe("AI model source dialogs", () => {
  it("follows Check again from a source's menu to its result", async () => {
    pacedSteps();
    await show();
    const status = () =>
      document.querySelector('#settings-models li [role="status"]')
        ?.textContent;
    // A check that went well leaves the row quiet.
    expect(status()).toBeUndefined();

    await selectMenuItem("Check again");
    expect(page.requests).toContainEqual([
      "POST",
      "/api/models/sources/mac/check",
      undefined,
    ]);
    expect(dialog()?.textContent).toContain("Checking Qwen3 8B");
    expect(dialog()?.textContent).not.toContain("Added to your sources");

    await finishCheck(mac.id, 147);
    expect(dialog()?.textContent).toContain("Qwen3 8B is ready");
    expect(dialog()?.textContent).toContain(
      "Answered in 1.2 s · used 147 tokens",
    );
    await click(button("Done"));
    expect(dialog()).toBeNull();
    expect(status()).toBeUndefined();
  });

  it("starts Add a source at the place chosen, and gives focus back to it", async () => {
    page.sources = [];
    await show();
    const modelSelect = () =>
      document.querySelector<HTMLButtonElement>(
        '[role="dialog"] button[data-slot="popover-trigger"]',
      ) ?? undefined;
    const provider = place("With an AI provider");
    await click(provider);
    expect(document.querySelector('input[name="where"]')).toBeNull();
    expect(document.body.textContent).toContain("Adding it runs a check");
    await click(button("Back"));
    const selected = document.querySelector<HTMLInputElement>(
      'input[name="where"]:checked',
    );
    expect(selected?.labels?.[0]?.textContent).toMatch(/^With an AI provider/);
    await click(button("Continue"));
    expect(document.body.textContent).toContain("Adding it runs a check");
    await enterText(labelled("API key"), "sk-or-v1-test-key-4f2a");
    await click(button("Check key"));
    expect(document.body.textContent).toContain("The key works");
    expect(modelSelect()).toBeDefined();

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(document.querySelector("[role=dialog]")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(provider));

    await click(place("On a computer in your home"));
    expect(labelled("Address")).toBeDefined();
    expect(modelSelect()).toBeUndefined();
    expect(button("Add and check").disabled).toBe(true);
  });

  it("focuses the first available choice if the last source disappears while adding", async () => {
    page.sources = [mac];
    page.usage = undefined;
    await show();
    await click(button("Add a source"));
    page.sources = [];
    await act(async () => live.refresh());
    await click(button("Cancel"));
    const firstChoice = place("On a computer in your home");
    expect(firstChoice).toBeDefined();
    await vi.waitFor(() => expect(document.activeElement).toBe(firstChoice));
  });

  it("can change to the sole available model when the saved model is gone", async () => {
    pacedSteps();
    await show();
    await selectMenuItem("Change model");
    // The saved model is gone, and none is chosen for the household.
    expect(button("Save").disabled).toBe(true);
    await chooseModel("Llama3.2 3B");
    await click(button("Save"));
    expect(page.requests).toContainEqual([
      "PATCH",
      "/api/models/sources/mac",
      { model: "llama3.2:3b" },
    ]);
    expect(dialog()?.textContent).toContain("Checking Llama3.2 3B");
    expect(dialog()?.textContent).toContain("Model changed");
    await finishCheck("mac", 147);
    expect(dialog()?.textContent).toContain("Llama3.2 3B is ready");
    expect(dialog()?.textContent).toContain(
      "Answered in 1.2 s · used 147 tokens",
    );
  });

  it("explains when a saved source lists no models to choose from", async () => {
    await show();
    vi.mocked(coreJson).mockResolvedValueOnce({ found: true, models: [] });
    await selectMenuItem("Change model");
    expect(dialog()?.textContent).toContain(
      "This source has no models to choose from.",
    );
    expect(dialog()?.querySelector('[role="alert"]')).toBeNull();
    expect(button("Save").disabled).toBe(true);
  });

  it("replaces the key for a saved Anthropic source", async () => {
    pacedSteps();
    page.sources.push(anthropic);
    await show();
    await selectMenuItem("Replace key", anthropic);
    await enterText(
      document.querySelector<HTMLInputElement>('input[aria-label="API key"]')!,
      "sk-ant-api03-new-test-key",
    );
    await click(button("Save"));

    expect(page.requests).toContainEqual([
      "PATCH",
      "/api/models/sources/anthropic",
      { key: "sk-ant-api03-new-test-key" },
    ]);
    // The new key is checked, and the dialog follows the check.
    expect(dialog()?.textContent).toContain("Checking Claude Sonnet 5.5");
    expect(dialog()?.textContent).toContain("Key replaced");
    await finishCheck(anthropic.id, 213);
    expect(dialog()?.textContent).toContain("Claude Sonnet 5.5 is ready");
    expect(dialog()?.textContent).toContain(
      "Answered in 1.2 s · used 213 tokens",
    );
    await click(button("Done"));
    expect(dialog()).toBeNull();
  });

  it("marks a refused replacement key until the field is edited", async () => {
    page.sources.push(anthropic);
    await show();
    await selectMenuItem("Replace key", anthropic);
    const key = document.querySelector<HTMLInputElement>(
      'input[aria-label="API key"]',
    )!;
    await enterText(key, "sk-ant-api03-refused-test-key");
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(403, "forbidden"));
    await click(button("Save"));
    const alert = () => dialog()?.querySelector('[role="alert"]');
    expect(alert()?.textContent).toContain(
      "Anthropic didn't take that key. Check it in your account there.",
    );
    expect(alert()?.querySelector("[data-slot=alert-title]")).toBeNull();
    expect(key.getAttribute("aria-invalid")).toBe("true");
    await enterText(key, "sk-ant-api03-another-test-key");
    expect(key.getAttribute("aria-invalid")).toBe("false");
    expect(alert()).toBeNull();
  });

  it("reports a lost address check without repeating credentials or marking the field invalid", async () => {
    page.sources = [];
    await show();
    await click(place("On a computer in your home"));
    const address = labelled("Address");
    await enterText(address, "http://user:example-password@studio.local");
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Disconnected"));
    await click(button("Check"));
    expect(problemLines(dialog()?.querySelector('[role="alert"]'))).toEqual([
      "Couldn't check the address",
      "Sanctum didn't answer. Check that it's on, then try again.",
    ]);
    expect(address.getAttribute("aria-invalid")).toBe("false");
    expect(button("Check again").disabled).toBe(false);
  });

  it("adds a computer once Sanctum has found Ollama there", async () => {
    pacedSteps();
    await show();
    await click(button("Add a source"));
    expect(
      [
        ...dialog()!.querySelectorAll<HTMLInputElement>('input[name="where"]'),
      ].map((input) => input.labels?.[0]?.textContent),
    ).toEqual([
      "On SanctumWith the Ollama app.Local",
      "On a computer in your homeA Mac or PC that runs Ollama.Local",
      "With an AI providerOpenRouter, Anthropic or OpenAI, with your own API key.Cloud",
    ]);
    await click(
      [...document.querySelectorAll("input[type=radio]")].at(
        1,
      ) as HTMLInputElement,
    );
    await click(button("Continue"));
    expect(button("Add and check").disabled).toBe(true);

    await enterText(labelled("Address"), "192.168.1.9");
    await click(button("Check"));
    // What the check found is the field's own line, under it.
    const address = labelled("Address");
    expect(address.getAttribute("aria-invalid")).toBe("true");
    const line = address
      .closest("div")!
      .parentElement!.querySelector('[role="alert"]');
    expect(line?.textContent).toContain(
      "Nothing answered at 192.168.1.9:11434",
    );
    expect(line?.querySelector("[data-slot=alert-title]")).toBeNull();
    expect(button("Check again")).toBeDefined();

    await enterText(labelled("Address"), "studio.local");
    await click(button("Check"));
    expect(document.body.textContent).toContain(
      "Found Ollama at 192.168.1.50:11434, with 1 model",
    );
    const helpId = button("Choose a model").getAttribute("aria-describedby");
    expect(document.getElementById(helpId ?? "")?.textContent).toBe(
      "For another model, run ollama pull on that computer, then check again.",
    );
    await enterText(labelled("Computer"), "Studio Mac");
    expect(button("Add and check").disabled).toBe(true);
    await chooseModel("Llama3.2 3B");
    page.sources = [...page.sources, { ...router, id: "other-client" }];
    await click(button("Add and check"));
    expect(page.requests).toContainEqual([
      "POST",
      "/api/models/sources",
      {
        kind: "computer",
        address: "192.168.1.50:11434",
        computer: "Studio Mac",
        model: "llama3.2:3b",
      },
    ]);
    // The dialog stays on the new source's check until it ends.
    expect(dialog()?.textContent).toContain("Checking Llama3.2 3B");
    expect(dialog()?.textContent).toContain("Added to your sources");
    await finishCheck("studio", 312);
    expect(dialog()?.textContent).toContain("Llama3.2 3B is ready");
    expect(dialog()?.textContent).toContain(
      "Your home still uses Qwen3 8B on Office Mac.",
    );
    expect(dialog()?.textContent).toContain(
      "Answered in 1.2 s · used 312 tokens",
    );
    expect(button("Switch to Llama3.2 3B")).toBeDefined();
    await click(button("Done"));
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("closes after saving when an older core returns two unfamiliar sources", async () => {
    page.includeAddedSourceId = false;
    await show();
    await click(button("Add a source"));
    await click(
      document.querySelectorAll<HTMLInputElement>('input[name="where"]')[1]!,
    );
    await click(button("Continue"));
    await enterText(labelled("Address"), "studio.local");
    await click(button("Check"));
    await enterText(labelled("Computer"), "Studio Mac");
    await chooseModel("Llama3.2 3B");
    page.sources = [...page.sources, { ...router, id: "other-client" }];
    await click(button("Add and check"));
    expect(dialog()).toBeNull();
    expect(page.container.textContent).toContain("Llama3.2 3B on Studio Mac");
  });

  it("requires another selection when rechecking removes the selected model", async () => {
    await show();
    await click(button("Add a source"));
    await click(
      document.querySelectorAll<HTMLInputElement>('input[name="where"]')[1]!,
    );
    await click(button("Continue"));
    await enterText(labelled("Address"), "studio.local");
    await click(button("Check"));
    await enterText(labelled("Computer"), "Studio Mac");
    await chooseModel("Llama3.2 3B");
    expect(button("Add and check").disabled).toBe(false);
    page.offeredModels = [{ id: mac.model, name: mac.modelName }];
    await click(button("Check"));
    expect(dialog()?.textContent).toContain("Choose a model");
    expect(button("Add and check").disabled).toBe(true);
    await chooseModel(mac.modelName);
    expect(button("Add and check").disabled).toBe(false);
  });

  it("adds a provider once its key works", async () => {
    await show();
    await click(button("Add a source"));
    const provider = [...document.querySelectorAll("input[type=radio]")].at(
      2,
    ) as HTMLInputElement;
    await click(provider);
    await click(button("Continue"));
    expect(document.body.textContent).toContain("Adding it runs a check");
    await enterText(labelled("API key"), "sk-or-v1-test-key-4f2a");
    await click(button("Check key"));
    expect(document.body.textContent).toContain(
      "The key works. It can use 1 model.",
    );
    expect(document.body.textContent).toContain(
      "The check uses up to about 1,000 tokens.",
    );
    // A provider lists only models that can use the tool: no help to give.
    expect(document.body.textContent).not.toContain("can use tools");
    expect(button("Choose a model").hasAttribute("aria-describedby")).toBe(
      false,
    );
    await chooseModel("Llama3.2 3B");
    await click(button("Add and check"));
    expect(page.requests).toContainEqual([
      "POST",
      "/api/models/sources",
      {
        kind: "openrouter",
        key: "sk-or-v1-test-key-4f2a",
        model: "llama3.2:3b",
      },
    ]);
  });

  it("checks only the key entered for the selected provider", async () => {
    await show();
    await click(button("Add a source"));
    await click(
      document.querySelectorAll<HTMLInputElement>('input[name="where"]')[2]!,
    );
    await click(button("Continue"));
    const key = labelled("API key");
    await enterText(key, "sk-or-v1-test-key-4f2a");
    expect(document.body.textContent).not.toContain("keeps the start");
    await click(button("Anthropic"));
    expect(document.body.textContent).toContain(
      "Anthropic keeps the start of a conversation for a few minutes to answer faster.",
    );
    expect(key.value).toBe("");
    expect(button("Check key").disabled).toBe(true);
    expect(
      page.requests.filter(([, path]) => path === "/api/models/look"),
    ).toEqual([]);

    await enterText(key, "sk-ant-api03-test-key-7c1d");
    await click(button("Check key"));
    expect(page.requests).toContainEqual([
      "POST",
      "/api/models/look",
      { kind: "anthropic", key: "sk-ant-api03-test-key-7c1d" },
    ]);
  });

  it("adds Ollama on Sanctum, then points to its page for a model", async () => {
    // Ollama doesn't answer yet while its image downloads.
    page.isOllamaAvailable = false;
    await show();
    await click(button("Add a source"));
    await click(button("Continue"));

    expect(document.body.textContent).toContain(
      "Add the Ollama app, then download a model on its page.",
    );
    expect(document.body.textContent).toContain("Run AI models at home");
    expect(document.body.textContent).toContain("MemoryAbout 4.1 GB");
    expect(document.body.textContent).toContain("StorageA few GB per model");
    await click(button("Add Ollama"));
    expect(page.requests).toContainEqual([
      "POST",
      "/api/apps/add",
      { id: "sanctum.ollama", version: "0.1.0" },
    ]);
    expect(document.body.textContent).toContain("Ollama is added to Sanctum");
    expect(document.body.textContent).toContain(
      "Go to the Ollama app to download a model.",
    );
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(
      page.requests.filter(([, path]) => path === "/api/models/look"),
    ).toEqual([]);

    await click(button("Open Ollama"));
    expect(openApp).toHaveBeenCalledWith("sanctum.ollama");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("explains when Ollama was added but couldn't start", async () => {
    await show();
    await click(button("Add a source"));
    await click(button("Continue"));
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(500, "app_failed"));

    await click(button("Add Ollama"));

    expect(problemLines(dialog()?.querySelector('[role="alert"]'))).toEqual([
      "Ollama didn't start",
      "It's added, but Sanctum couldn't start it. It tries again when it restarts.",
    ]);
  });

  it("opens Storage instead of adding Ollama when it does not fit", async () => {
    page.ollamaShortfalls = [
      { kind: "space", needs: 256_000_000, free: 128_000_000 },
    ];
    const openSettings = vi.fn();
    await show(openSettings);
    await click(button("Add a source"));
    await click(button("Continue"));

    const sheet = dialog()!;
    expect(sheet.querySelector("h2")?.textContent).toBe(
      "Not enough storage for Ollama",
    );
    expect(sheet.textContent).toContain("free up 128 MB");
    expect(sheet.textContent).not.toContain("then download a model");
    expect(sheet.textContent).not.toContain("Run AI models at home");

    await click(button("Free up space"));
    expect(dialog()).toBeNull();
    expect(openSettings).toHaveBeenCalledWith("system", { card: "storage" });
    expect(page.requests.some(([, path]) => path === "/api/apps/add")).toBe(
      false,
    );
  });

  it("reports an unreachable Ollama without saying it needs a model", async () => {
    page.installed = [ollamaApp];
    page.isOllamaAvailable = false;
    await show();
    await click(button("Add a source"));
    await click(button("Continue"));

    expect(problemLines(document.querySelector('[role="alert"]'))).toEqual([
      "Ollama's models didn't load",
      "Ollama isn't answering. Check that the Ollama app is running.",
    ]);
    expect(document.body.textContent).not.toContain(
      "Go to the Ollama app to download a model.",
    );
    expect(button("Open Ollama")).toBeDefined();
  });

  it("focuses Add a source after saving the first model on Sanctum", async () => {
    page.sources = [];
    page.includeAddedSourceId = false;
    page.installed = [ollamaApp];
    page.sanctumModels = [
      { id: "qwen3:4b", name: "Qwen3 4B", size: 2_500_000_000 },
      { id: "qwen3:1.7b", name: "Qwen3 1.7B", size: 1_400_000_000 },
    ];
    await show();
    const opener = place("On Sanctum");
    await click(opener);

    expect(document.body.textContent).toContain("Choose a model.");
    expect(document.body.textContent).toContain("qwen3:4b · 2.5 GB");
    await click(labelled("Qwen3 1.7Bqwen3:1.7b · 1.4 GB"));
    await click(button("Add and check"));
    expect(page.requests).toContainEqual([
      "POST",
      "/api/models/sources",
      { kind: "sanctum", model: "qwen3:1.7b" },
    ]);
    await click(button("Close"));
    expect(opener.isConnected).toBe(false);
    const addSource = button("Add a source");
    expect(addSource).toBeDefined();
    await vi.waitFor(() => expect(document.activeElement).toBe(addSource));
  });
});
