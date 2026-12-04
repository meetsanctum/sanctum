import { z } from "zod";

import type { Language } from "./languages.js";
import { pressWords } from "./press-words.js";

// What a remote's presses are called: an action's name as its driver says it,
// and the button and the press that name tells.

/**
 * One of a button's press actions, by its driver's name, such as single,
 * double, hold or Zigbee2MQTT's on_press and up_hold.
 */
export const buttonAction = z
  .string()
  .regex(
    /^[A-Za-z0-9][\w.:-]{0,63}$/,
    "use a short action name such as single",
  );

// The words for a kind of press at the end of an action's name.
const pressKinds = new Set([
  "press",
  "hold",
  "click",
  "single",
  "double",
  "triple",
  "quadruple",
  "many",
  "long",
]);

/**
 * One of a remote's actions as its button and the press, as drivers name
 * them: up_hold is the up button's hold and button_1_double button 1's
 * double press; single, with no button named, is the remote's one button.
 * A press word before press is one press, as ESPHome's firmware names them:
 * double_press is a double press, up_long_press the up button's long press.
 */
export function pressParts(action: string): {
  button: string | null;
  press: string;
} {
  const words = action.split("_");
  const last = words.at(-1)!.toLowerCase();
  const before = words.at(-2)?.toLowerCase();
  const length =
    last === "press" &&
    before !== undefined &&
    before !== "press" &&
    pressKinds.has(before)
      ? 2
      : 1;
  if (words.length <= length || !pressKinds.has(last)) {
    return { button: null, press: action };
  }
  return {
    button: words.slice(0, -length).join("_"),
    press: words.slice(-length).join("_"),
  };
}

// What a remote's actions and buttons are called on screen and in the names
// apps give what they keep, in the language asked for. Apps' pages read
// these through ui-sdk.

// The common actions, by the ids remotes give them.
type CommonPress = keyof (typeof pressWords)["en"]["presses"];
const common = new Map<string, CommonPress>([
  ["press", "press"],
  ["click", "single"],
  ["single", "single"],
  ["double", "double"],
  ["triple", "triple"],
  ["quadruple", "quadruple"],
  ["hold", "hold"],
  ["long", "long"],
  ["on", "on"],
  ["off", "off"],
]);

const wordsIn = (language: Language) => pressWords[language] ?? pressWords.en;

const wordsOf = (id: string) => id.split(/[_\s-]+/).filter(Boolean);

// An action or a button the remote names itself, in its driver's words:
// "Brightness step up" to start a line, "brightness step up" inside one.
function asLabel(words: readonly string[]) {
  const text = words.join(" ").toLowerCase();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function worded(language: Language, action: string, form: "label" | "phrase") {
  const words = wordsOf(action.replace(/^button_(\d+)_/, "$1_"));
  const [first = action, second] = words;
  const say = wordsIn(language);
  const numbered = /^\d+$/.test(first) && second !== undefined;
  const id = (numbered ? words.slice(1) : words).join("_");
  const parts = pressParts(id);
  // Keep the English names drivers have used for these compound actions.
  // Another language says the button and the press: "Ein-Taste drücken".
  if (language !== "en" && !numbered && parts.button !== null) {
    const kind = common.get(
      parts.press === "press" ? "press" : parts.press.replace(/_press$/, ""),
    );
    if (kind) {
      return say.buttonPress(
        buttonLabel(parts.button, language),
        say.presses[kind].phrase,
      );
    }
  }
  const bare =
    language !== "en" && id.endsWith("_press") && parts.button === null
      ? id.slice(0, -"_press".length)
      : id;
  const press = common.get(bare);
  if (numbered && (press || words.length === 2)) {
    return say.numbered(
      first,
      press ? say.presses[press].phrase : second.toLowerCase(),
    );
  }
  if (press) return say.presses[press][form];
  return form === "label" ? asLabel(words) : words.join(" ").toLowerCase();
}

/**
 * What to call one of a remote's actions, to start a line: "Single press"
 * for single, "On press" for on_press or "1 double press" for
 * button_1_double. English unless a language is given.
 */
export function pressLabel(action: string, language: Language = "en") {
  return worded(language, action, "label");
}

/**
 * What to call one of a remote's actions inside a line, as in "Office
 * Remote, double press". English unless a language is given.
 */
export function pressPhrase(action: string, language: Language = "en") {
  return worded(language, action, "phrase");
}

/**
 * What to call one of a remote's buttons, such as "Up button" or "Button 1".
 * English unless a language is given.
 */
export function buttonLabel(button: string, language: Language = "en") {
  const words = wordsOf(button.replace(/^button_/, ""));
  const say = wordsIn(language);
  if (words.length === 1 && /^\d+$/.test(words[0]!)) {
    return say.button(words[0]!);
  }
  const name = words.join(" ").toLowerCase();
  return Object.hasOwn(say.buttons, name)
    ? say.buttons[name as keyof typeof say.buttons]
    : say.namedButton(asLabel(words));
}
