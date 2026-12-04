// @vitest-environment jsdom
import { compare } from "@meetsanctum/ui-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  container,
  fakeClient,
  pageProps,
  show,
  speaker,
  text,
} from "./page-support";

vi.mock(import("@meetsanctum/ui-sdk"), async (original) => {
  const sdk = await original();
  return { ...sdk, compare: vi.fn(sdk.compare) };
});

// The Assistant's page and Setup on a German screen: its own words in
// German, what to say in the language speech uses, which can be English on
// a German screen and German on an English one, and speakers in German order.

const office = speaker("office-speaker", "Office Speaker", "office");
const kitchen = speaker("kitchen-speaker", "Äußerer Lautsprecher", "kitchen", {
  muted: true,
});

const ready = (speech: "en" | "de") => ({
  state: "ready" as const,
  language: speech,
  speechLanguage: speech,
  activeLanguage: speech,
});

const lang = (value: string) =>
  [...container.querySelectorAll(`[lang="${value}"]`)].map(
    (each) => each.textContent,
  );

describe("the Assistant's page in German", () => {
  it("words the page in German and what to say in German", async () => {
    const { client } = fakeClient({
      hearing: ready("de"),
      devices: [office, kitchen],
    });
    await show(client, "main", pageProps(), undefined, "de");

    expect(text()).toContain("Steuere dein Zuhause mit deiner Stimme");
    expect(text()).toContain(
      "Probier „Mach das Licht aus“ an einem Lautsprecher im Raum Kitchen.",
    );
    expect(text()).toContain("Bereit auf Deutsch");
    expect(text()).toContain("Smarte Lautsprecher");
    expect(text()).toContain(
      "Kitchen · Mikrofone aus · schalte sie auf seiner Seite ein",
    );
    expect(text()).toContain("Nur einfache Befehle");
    expect(text()).toContain("„Stell das Licht auf vierzig Prozent“");
    expect(text()).toContain("Oder heller und dunkler");
    expect(text()).toContain("Was du sagen kannst");
    expect(container.querySelector("h1")?.textContent).toBe("Assistent");
    expect(container.querySelector("h1")?.getAttribute("lang")).toBe("de");
  });

  it("orders the speaker rows using the screen language", async () => {
    const { client } = fakeClient({
      hearing: ready("en"),
      devices: [office, kitchen],
    });
    const names = () =>
      [
        ...container.querySelectorAll(
          'section[aria-labelledby="assistant-speakers"] button .truncate',
        ),
      ].map((name) => name.textContent);
    // These names have the same order in both real collators.
    await vi.mocked(compare).withImplementation(
      (language) => (a, b) =>
        language === "de" ? a.localeCompare(b, "de") : b.localeCompare(a, "en"),
      async () => {
        await show(client, "main", pageProps(), undefined, "en");
        expect(names()).toEqual(["Office Speaker", "Äußerer Lautsprecher"]);
        await show(client, "main", pageProps(), undefined, "de");
        expect(names()).toEqual(["Äußerer Lautsprecher", "Office Speaker"]);
      },
    );
  });

  it("quotes English commands on a German screen", async () => {
    const { client } = fakeClient({
      hearing: ready("en"),
      devices: [office],
      source: { name: "Office Mac", model: "Qwen3 8B", inHome: true },
    });
    await show(client, "main", pageProps(), undefined, "de");

    expect(text()).toContain("Probier „Turn off the Office lights“.");
    expect(text()).toContain("Bereit auf Englisch");
    expect(text()).toContain("Oder brighter und dimmer");
    expect(lang("en")).toEqual(
      expect.arrayContaining([
        "Set the lights to forty percent",
        "Put it back",
        "brighter",
        "dimmer",
        "bright",
        "blue",
      ]),
    );
    expect(
      [...container.querySelectorAll('p span[lang="en"]')].some(
        (phrase) => phrase.textContent === "Put it back",
      ),
    ).toBe(true);
  });

  it("words what it's doing while it switches language", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "downloading",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "en",
      },
      devices: [office],
    });
    await show(client, "main", pageProps(), undefined, "de");

    expect(text()).toContain("Wechsel zu Deutsch");
    expect(text()).toContain("Englisch funktioniert bis dahin weiter.");
    expect(
      container
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-label"),
    ).toBe("Spracherkennung für Deutsch wird heruntergeladen");
  });

  it("words Setup in German, with what an AI model answers", async () => {
    const { client } = fakeClient({
      hearing: { ...ready("de"), openSpeech: true },
      devices: [office],
      source: { name: "Office Mac", model: "Qwen3 8B", inHome: true },
    });
    await show(client, "setup", pageProps(), undefined, "de");

    expect(text()).toContain("Probier es aus");
    expect(text()).toContain("„Mach das Licht aus“");
    expect(text()).toContain(
      "Sag an einem Lautsprecher im Raum Office zuerst sein Aktivierungswort.",
    );
    expect(text()).toContain("„Mach es hier gemütlich“");
    expect(text()).toContain("sagt der Lautsprecher „Einen Moment“.");
    expect(text()).toContain("Office Mac · bleibt in deinem Zuhause");
    expect(text()).toContain("Deine smarten Lautsprecher");
  });

  it("marks the English speaker reply on the German Setup page", async () => {
    const { client } = fakeClient({
      hearing: { ...ready("en"), openSpeech: true },
      devices: [office],
      source: { name: "Office Mac", model: "Qwen3 8B", inHome: true },
    });
    await show(client, "setup", pageProps(), undefined, "de");

    expect(text()).toContain("sagt der Lautsprecher „One moment“.");
    expect(lang("en")).toContain("One moment");
  });
});
