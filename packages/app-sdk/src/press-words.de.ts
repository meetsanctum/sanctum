import type { PressWords } from "./press-words.js";

// What a remote's presses and buttons are called in German, in Apple's
// terms where it has them ("Zweimal drücken").

export const de: PressWords = {
  presses: {
    press: { label: "Drücken", phrase: "drücken" },
    single: { label: "Einmal drücken", phrase: "einmal drücken" },
    double: { label: "Zweimal drücken", phrase: "zweimal drücken" },
    triple: { label: "Dreimal drücken", phrase: "dreimal drücken" },
    quadruple: { label: "Viermal drücken", phrase: "viermal drücken" },
    hold: { label: "Gedrückt halten", phrase: "gedrückt halten" },
    long: { label: "Lange drücken", phrase: "lange drücken" },
    on: { label: "Ein", phrase: "ein" },
    off: { label: "Aus", phrase: "aus" },
  },
  numbered: (button, phrase) => `Taste ${button}, ${phrase}`,
  button: (number) => `Taste ${number}`,
  buttons: {
    on: "Ein-Taste",
    off: "Aus-Taste",
    up: "Hoch-Taste",
    down: "Runter-Taste",
    left: "Linke Taste",
    right: "Rechte Taste",
  },
  namedButton: (name) => `Taste „${name}“`,
  buttonPress: (button, phrase, form) => {
    const name =
      form === "phrase"
        ? button.replace(/^(?:Linke|Rechte) /u, (adjective) =>
            adjective.toLowerCase(),
          )
        : button;
    return `${name} ${phrase}`;
  },
};
