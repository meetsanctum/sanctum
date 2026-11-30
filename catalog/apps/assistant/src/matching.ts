import type { SentenceBlank } from "@meetsanctum/app-sdk";

import type {
  ChoiceName,
  Choices,
  Intent,
  LanguageSentences,
  Look,
} from "./sentences.js";

// Matches what someone said or typed against the Assistant's templates, with
// the home's names in their blanks. Speech recognition hands back the words
// of one template, so a spoken request matches exactly; a typed one matches
// when it is one of the sentences, in any case and with punctuation. Words
// match whole, so "turn on" never matches "turnon" and a name never matches
// inside a longer word.

/** The home's names for each blank, as the home writes them. */
export type HomeNames = Record<SentenceBlank, readonly string[]>;

/** A sentence that matched: what it asks, the names in it and its choices. */
export type Matched = {
  intent: Intent;
  names: Partial<Record<SentenceBlank, string>>;
  choices: {
    switch?: "on" | "off";
    step?: "brighter" | "dimmer";
    percent?: number;
    look?: Look;
  };
};

// A word starts and ends where the words are: at a space or the end of the
// text, which normalized() leaves between all words. A Unicode letter class
// would say the same there, but V8 takes about 30 times as long to build an
// expression with one at every word, and every request builds them anew
// whenever the home's names change.
const wordStart = "(?<!\\S)";
const wordEnd = "(?!\\S)";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Lower case, one space between words, one kind of apostrophe, and no
 * punctuation but within names.
 */
export function normalized(text: string) {
  return text
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.,!?;:"“”„«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Whole words, in any order of the given words, longest first, so a longer
// name wins over one it starts with ("Office Light" over "Office").
function wordsPattern(words: readonly string[]) {
  const unique = [...new Set(words.map(normalized).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  return unique
    .map((word) => word.split(" ").map(escape).join("\\s+"))
    .join("|");
}

/** A template as a regular expression, or null when a blank has no names. */
export function compile(
  template: string,
  choices: Choices,
  names: HomeNames,
): RegExp | null {
  let pattern = "";
  const tokens =
    template.match(
      /<percent>\s+\p{L}+|\{[^{}]*\}|<[^<>]*>|[()[\]|]|\s+|[^\s()[\]{}<>|]+/gu,
    ) ?? [];
  for (const token of tokens) {
    if (token === "(" || token === "[") pattern += "(?:";
    else if (token === ")") pattern += ")";
    else if (token === "]") pattern += ")?";
    else if (token === "|") pattern += "|";
    else if (/^\s+$/u.test(token)) pattern += "\\s*";
    else if (token.startsWith("{")) {
      const blank = token.slice(1, -1) as SentenceBlank;
      const alternatives = wordsPattern(names[blank] ?? []);
      if (!alternatives) return null;
      pattern += `${wordStart}(?<${blank}>${alternatives})${wordEnd}`;
    } else if (token.startsWith("<percent>") && token !== "<percent>") {
      // Digits and the % sign belong to the brightness value, never a name.
      const unit = escape(normalized(token.slice("<percent>".length)));
      const spelled = wordsPattern(Object.keys(choices.percent));
      pattern += `${wordStart}(?:(?<percent>${spelled})\\s+${unit}|(?<digits>[0-9]{1,3})\\s*(?:%|${unit}))${wordEnd}`;
    } else if (token.startsWith("<")) {
      const choice = token.slice(1, -1) as ChoiceName;
      pattern += `${wordStart}(?<${choice}>${wordsPattern(Object.keys(choices[choice]))})${wordEnd}`;
    } else {
      pattern += `${wordStart}${escape(normalized(token))}${wordEnd}`;
    }
  }
  return new RegExp(`^\\s*${pattern}\\s*$`, "u");
}

// The name as the home writes it, for the words that matched it.
function nameOf(names: readonly string[], matched: string) {
  return names.find((name) => normalized(name) === normalized(matched));
}

// Each template's expression for one language and one set of names, made
// when first needed and kept for the same names, whichever object holds
// them: every request reads the home's names afresh, and a light's name
// makes a long expression. A request asks with up to three sets (none, the
// home's, the home's with its moods), so a few are kept, the oldest going
// first once the names change.
const keptNameSets = 4;
const expressions = new WeakMap<
  LanguageSentences,
  Map<string, (RegExp | null)[]>
>();

function expressionsOf(language: LanguageSentences, names: HomeNames) {
  let byNames = expressions.get(language);
  if (!byNames) expressions.set(language, (byNames = new Map()));
  const key = JSON.stringify([
    names.room,
    names.floor,
    names.light,
    names.mood,
  ]);
  let made = byNames.get(key);
  if (made) {
    // Most recently used last, so the oldest is first in line to go.
    byNames.delete(key);
  } else {
    made = [];
    if (byNames.size >= keptNameSets) {
      byNames.delete(byNames.keys().next().value!);
    }
  }
  byNames.set(key, made);
  return (index: number) => {
    // A template whose blank has no names is kept as null, not made again.
    if (made[index] === undefined) {
      made[index] = compile(
        language.sentences[index]!.template,
        language.choices,
        names,
      );
    }
    return made[index];
  };
}

/** The first sentence that matches the words, or null for none. */
export function match(
  text: string,
  language: LanguageSentences,
  names: HomeNames,
): Matched | null {
  const words = normalized(text);
  const expressionOf = expressionsOf(language, names);
  for (const [index, { intent }] of language.sentences.entries()) {
    const found = expressionOf(index)?.exec(words);
    if (!found) continue;
    const groups = found.groups ?? {};
    const matched: Matched = { intent, names: {}, choices: {} };
    for (const blank of ["room", "floor", "light", "mood"] as const) {
      const said = groups[blank];
      if (said === undefined) continue;
      const name = nameOf(names[blank], said);
      if (name !== undefined) matched.names[blank] = name;
    }
    const choice = <Name extends ChoiceName>(name: Name) => {
      const said = groups[name];
      return said === undefined
        ? undefined
        : (language.choices[name][normalized(said)] as Choices[Name][string]);
    };
    const switched = choice("switch");
    if (switched !== undefined) matched.choices.switch = switched;
    const step = choice("step");
    if (step !== undefined) matched.choices.step = step;
    const look = choice("look");
    if (look !== undefined) matched.choices.look = look;
    const percent =
      groups.digits === undefined ? choice("percent") : Number(groups.digits);
    if (percent !== undefined) {
      if (
        groups.digits !== undefined &&
        !Object.values(language.choices.percent).includes(percent)
      ) {
        continue;
      }
      matched.choices.percent = percent;
    }
    return matched;
  }
  return null;
}
