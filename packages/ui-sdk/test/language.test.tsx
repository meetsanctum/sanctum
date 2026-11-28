import type { Language } from "@meetsanctum/app-sdk/languages";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import {
  LanguageProvider,
  useLanguage,
  useWords,
  type WordsByLanguage,
} from "../src/language";

// A screen's language, as the shell or a page's frame provides it, and a
// words module's entries in it.

const lights = {
  title: "Lights",
  count: (count: number) => `${count} on`,
};
const words: WordsByLanguage<typeof lights> = {
  en: lights,
  de: { title: "Licht", count: (count) => `${count} an` },
};

function Shown() {
  const { title, count } = useWords(words);
  return (
    <p lang={useLanguage()}>
      {title}: {count(2)}
    </p>
  );
}

const shown = (language?: Language) =>
  renderToStaticMarkup(
    language ? (
      <LanguageProvider language={language}>
        <Shown />
      </LanguageProvider>
    ) : (
      <Shown />
    ),
  );

it("writes in English outside a shell or a frame", () => {
  expect(shown()).toBe('<p lang="en">Lights: 2 on</p>');
});

it("writes in the screen's language", () => {
  expect(shown("de")).toBe('<p lang="de">Licht: 2 an</p>');
});

it("writes English where a module has no words in the screen's language", () => {
  const html = renderToStaticMarkup(
    <LanguageProvider language="de">
      <EnglishOnly />
    </LanguageProvider>,
  );
  expect(html).toBe("<p>Lights</p>");
});

function EnglishOnly() {
  return <p>{useWords({ en: lights }).title}</p>;
}
