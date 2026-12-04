// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
  container,
  fakeClient,
  pageProps,
  show,
  speaker,
  text,
} from "./page-support";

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
    // German sorts Ä with A, before O.
    const speakers = text();
    expect(speakers.indexOf("Äußerer Lautsprecher")).toBeLessThan(
      speakers.indexOf("Office Speaker"),
    );
    expect(container.querySelector("h1")?.textContent).toBe("Assistent");
    expect(container.querySelector("h1")?.getAttribute("lang")).toBe("de");
  });

  it("quotes English commands on a German screen", async () => {
    const { client } = fakeClient({ hearing: ready("en"), devices: [office] });
    await show(client, "main", pageProps(), undefined, "de");

    expect(text()).toContain("Probier „Turn off the Office lights“.");
    expect(text()).toContain("Bereit auf Englisch");
    expect(text()).toContain("Oder brighter und dimmer");
    expect(lang("en")).toContain("Set the lights to forty percent");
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
});
