import type { Language } from "@meetsanctum/app-sdk/languages";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import {
  LanguageProvider,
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
  const {
    language,
    words: { title, count },
  } = useWords(words);
  return (
    <p lang={language}>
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
      <section lang="de">
        <EnglishOnly />
      </section>
    </LanguageProvider>,
  );
  expect(html).toBe('<section lang="de"><p lang="en">Lights</p></section>');
});

it("writes words modules in the pseudo-language, and nothing else", () => {
  const html = renderToStaticMarkup(
    <LanguageProvider language="de" pseudo>
      <Shown />
      <span>Office</span>
    </LanguageProvider>,
  );
  expect(html).toBe('<p lang="en">[Łîğĥţš··]: [2 ôñ·]</p><span>Office</span>');
});

function EnglishOnly() {
  const { language, words } = useWords({ en: lights });
  return <p lang={language}>{words.title}</p>;
}
