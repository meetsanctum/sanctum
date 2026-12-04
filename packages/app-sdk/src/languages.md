# Languages

How Sanctum is worded in each language it knows, what to watch when a
change adds or rewords text, and what adding a language takes. The terms
themselves are in the [glossary](glossary.md).

## Where words live

- UI text is in words modules, one file per language beside the code that
  shows it (`words.en.ts`, `words.de.ts`, or `<topic>-words.en.ts`), joined
  in a module such as `export const moodsWords = { en, de }`. English is
  the source; every other language is `Words<typeof en>`, the same entries
  with the same parameters.
- An app's manifest words (its name, summary, settings, widgets, pieces of
  automations) are `Localized`: a string in English only, or one per
  language. The core keeps every language and hands each client its own.
- Numbers, counts, lists, dates and sorting go through app-sdk's `words.ts`
  (`number`, `plural`, `list`, `date`, `compare`), in the locale the
  language's catalog entry names, never through a locale written in place.
- What a remote's presses and buttons are called is in app-sdk
  (`pressLabel`, `pressPhrase`, `buttonLabel`), so an app's service names
  them as its pages do.
- The Assistant's sentences are per language in its definition; smart
  speakers hear and speak a language only when its catalog entry names a
  recognition model and a voice.

## Which language

- Screens follow the language of whoever is signed in on the device, and
  shared screens the home's. What a person sees is worded when it is shown.
- What Sanctum or an app keeps under a name, and what smart speakers say,
  is in the home's language: devices' automatic names, the automations Moods
  keeps for remotes and motion. Whatever keeps such a name renames it when
  the home's language changes (`place.changed` for the home), as the core
  does for devices' names (`apps/core/src/devices/naming.ts`).
- Prefer keeping ids and wording them when shown, as Activity does. Keep a
  worded name only where people see it as a name and may change it.

## What to watch

- **Text that isn't in a words module.** A string built from ids
  (`action.replaceAll("_", " ")`), a fallback in English, or a name kept in
  storage shows English in every language. The pseudo-language,
  `?language=pseudo` in development and display builds, brackets and
  stretches every word read through a words module, so what stays plain is
  what doesn't.
- **Joining pieces of sentences.** A rule for one language rarely holds in
  another. English lowercases the next step's first letter ("…, then turn
  off the lights"); German keeps nouns' and names' capitals and makes only a
  leading article small. Join with a function in the words module, give it
  the parts rather than a finished string, and never change what people
  typed.
- **Words from drivers and other services.** Button and press ids arrive in
  the driver's English. Map the ones Sanctum knows to its own words, and
  keep the driver's words for the rest.
- **What `Intl` can and can't do.** It names a time zone in the language
  ("Mitteleuropäische Zeit") but not a zone's city; some zones it names only
  by an offset ("GMT+3"). Check what it returns, and fall back where it
  says nothing useful.
- **Length.** A manifest's summary is one line of at most 80 characters in
  every language, and kept names have the core's limits (120 characters for
  an automation): shorten the person's part, never cut the words. German
  runs about a third longer than English. A suspended hyphen
  ("Zigbee-Lichter, -Steckdosen") can wrap to a lone "-" at a line's end;
  write the words out.
- **Functions in words modules.** `untranslatedEntries` calls each with
  numbers as samples, so turn a parameter into a string
  (`` `${name}` ``) before calling a string's methods on it.
- **Checking.** Unit tests compare words, not screens. After a change that
  rewords or adds text, look at it on a real build in each language, the
  desktop app's included.

## Adding a language

1. Add its entry to `languages.ts`: its name in its own words and in
   English, its locale, and the speech recognition model and Piper voice
   that hear and speak it, or `null` for either. Settings' language lists
   and the home's language offer it from there.
2. Fix what the typecheck then finds: catalogs keyed by every language
   (`Record<Language, …>`), such as the press words and how a language
   writes a device's name.
3. Give every words module its file. Modules typed `WordsByLanguage` fall
   back to English without a word from the compiler, so go by the files:
   every `*.en.ts` under `apps/`, `packages/` and `catalog/apps/` needs its
   sibling. Word devices' types and categories in `device-words`, and the
   apps' manifest words, then run `pnpm manifest`.
4. Add the language's section and column to the [glossary](glossary.md):
   how it addresses people, its capitals in names, and its nouns with their
   gender and plural.
5. Check each module's entries with `untranslatedEntries`, as the German
   tests do, listing words that are the same in both languages.
6. If it can be spoken, give the Assistant its sentences and check that
   Sanctum's Speech-to-Phrase image has the model.
7. Look at every screen in the language, as above, with the home set to it
   as well, so kept names and speakers use it.
