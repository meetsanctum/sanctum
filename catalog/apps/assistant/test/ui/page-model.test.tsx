// @vitest-environment jsdom
import type { Hearing } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  button,
  container,
  fakeClient,
  pageProps,
  press,
  show,
  speaker,
  text,
} from "./page-support";

describe("the AI model section", () => {
  const ready: Hearing = {
    state: "ready",
    language: "en",
    speechLanguage: "en",
    activeLanguage: "en",
    openSpeechReady: true,
  };
  const office = speaker("s", "Office Speaker", "office");
  const local = { name: "Office Mac", model: "Qwen3 8B", inHome: true };
  const provider = {
    name: "OpenRouter",
    model: "Claude Haiku 4.5",
    inHome: false,
  };
  const sectionText = () =>
    [...container.querySelectorAll("section")].find(
      (each) => each.querySelector("h2")?.textContent === "AI model",
    )?.textContent ?? "";

  it.each([
    [
      "a model in the home",
      local,
      "Qwen3 8BOffice Mac · receives requests on your home network",
    ],
    [
      "a provider",
      provider,
      "Claude Haiku 4.5OpenRouter · what you ask it leaves your home",
    ],
  ])(
    "names %s and where it runs, and opens AI Models",
    async (_case, source, line) => {
      const { client } = fakeClient({
        hearing: ready,
        devices: [office],
        source,
      });
      const props = await show(client);
      expect(sectionText()).toContain(line);
      expect(sectionText()).toContain(
        "“Put it back” can undo the last light change if no mood has run since.",
      );
      expect(sectionText()).toContain(
        "Requests it can’t resolve may go to the AI model with room and device names and recent exchanges from the same device.",
      );
      expect(text()).toContain(
        "Anything else goes to the AI model, and takes a few seconds longer",
      );
      await press(source.model);
      expect(props.openAiModels).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["2026-11-25T23:05:00Z", "00:05"],
    ["2026-11-25T22:55:00Z", "25 Nov, 23:55"],
  ])(
    "shows an outage from %s in the home's time zone",
    async (downSince, since) => {
      vi.setSystemTime(new Date("2026-11-25T23:10:00Z"));
      try {
        const { client } = fakeClient({
          hearing: ready,
          devices: [office],
          source: { ...provider, downSince },
        });
        await show(client, "main", pageProps(), "Europe/Zurich");
        expect(button(provider.model).textContent).toBe(
          `${provider.model}OpenRouter · what you ask it leaves your home · not answering since ${since}`,
        );
        expect(text()).toContain(
          "The AI model hasn't answered its latest check",
        );
        expect(text()).not.toContain("takes a few seconds longer");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("offers to choose one when there's none", async () => {
    const { client } = fakeClient({ hearing: ready, devices: [office] });
    const props = await show(client);
    expect(sectionText()).toContain(
      "Simple commands onlyWith an AI model, it can answer anything else too.",
    );
    await press("Choose a model");
    expect(props.openAiModels).toHaveBeenCalledOnce();
  });

  it("replaces the empty state on refresh after a model is chosen", async () => {
    const { client, call, refresh } = fakeClient({
      hearing: ready,
      devices: [office],
    });
    await show(client);
    expect(sectionText()).toContain("Choose a model");
    call.mockResolvedValueOnce({ source: local });
    await refresh();
    expect(sectionText()).toContain(local.model);
    expect(sectionText()).not.toContain("Choose a model");
  });

  it("updates a mounted page after another client selects a provider", async () => {
    const { client, call, push, refresh } = fakeClient({
      hearing: ready,
      devices: [office],
      source: local,
    });
    await show(client);
    expect(sectionText()).toContain(local.name);

    let finishOldRead!: (value: { source: typeof local }) => void;
    call.mockReturnValueOnce(
      new Promise((resolve) => {
        finishOldRead = resolve;
      }),
    );
    await refresh();
    call.mockResolvedValueOnce({ source: provider });
    await act(async () => {
      push({ type: "models.source" });
    });
    expect(sectionText()).toContain("what you ask it leaves your home");
    await act(async () => finishOldRead({ source: local }));
    expect(sectionText()).toContain(provider.model);
    expect(sectionText()).not.toContain(local.name);
  });

  it("keeps a known model when refresh fails and distinguishes a failed first lookup", async () => {
    const { client, call, refresh } = fakeClient({
      hearing: ready,
      devices: [office],
      source: local,
    });
    call.mockRejectedValueOnce(new Error("offline"));
    await show(client);
    expect(text()).toContain("What you can say");
    expect(text()).not.toContain("Anything else needs an AI model");
    expect(sectionText()).toBe("");
    await refresh();
    expect(sectionText()).toContain(local.model);
    call.mockRejectedValueOnce(new Error("offline again"));
    await refresh();
    expect(sectionText()).toContain(local.model);
  });

  it("shows Setup's spoken model example once open speech is ready", async () => {
    const { client, push } = fakeClient({
      hearing: { ...ready, openSpeechReady: false },
      devices: [office],
      source: local,
    });
    await show(client, "setup");
    expect(text()).not.toContain("Make it cosy");
    await push({ type: "hearing", hearing: ready });
    expect(text()).toContain("“Make it cosy in the Office”");
    expect(text()).toContain(
      "the speaker lets you know it's working on your request",
    );
    expect(sectionText()).toContain(local.model);
    // Setup leaves out what the model does; the page says it.
    expect(sectionText()).not.toContain("recent exchanges");
  });

  it.each([null, { ...local, downSince: "2026-11-25T23:05:00Z" }])(
    "leaves the spoken model example out of Setup with an unavailable source (%j)",
    async (source) => {
      const { client } = fakeClient({
        hearing: ready,
        devices: [office],
        source,
      });
      await show(client, "setup");
      expect(text()).not.toContain("Make it cosy");
    },
  );

  it("describes the wait without quoting English next to the German example", async () => {
    const { client } = fakeClient({
      hearing: {
        ...ready,
        language: "de",
        speechLanguage: "de",
        activeLanguage: "de",
      },
      devices: [office],
      source: local,
    });
    await show(client, "setup");
    expect(text()).toContain("“Mach es hier gemütlich”");
    expect(text()).not.toContain("Make it cosy");
    expect(text()).not.toContain("One moment");
  });
});
