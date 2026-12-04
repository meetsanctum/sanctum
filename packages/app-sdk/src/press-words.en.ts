// What a remote's presses and buttons are called in English: each common
// action as a label, which starts a line ("Double press"), and as a phrase,
// which goes inside one ("Office Remote, double press").

export const en = {
  presses: {
    press: { label: "Press", phrase: "press" },
    single: { label: "Single press", phrase: "single press" },
    double: { label: "Double press", phrase: "double press" },
    triple: { label: "Triple press", phrase: "triple press" },
    quadruple: { label: "Quadruple press", phrase: "quadruple press" },
    hold: { label: "Hold", phrase: "hold" },
    long: { label: "Long press", phrase: "long press" },
    on: { label: "On", phrase: "on" },
    off: { label: "Off", phrase: "off" },
  },
  /** A press of one of a remote's numbered buttons: 1 double press. */
  numbered: (button: string, phrase: string) => `${button} ${phrase}`,
  /** A numbered button: Button 1. */
  button: (number: string) => `Button ${number}`,
  /** The buttons remotes name most. */
  buttons: {
    on: "On button",
    off: "Off button",
    up: "Up button",
    down: "Down button",
    left: "Left button",
    right: "Right button",
  },
  /** Any other button, by the remote's own name for it: Middle button. */
  namedButton: (name: string) => `${name} button`,
  /**
   * A press of a named button, where a language other than English says
   * both rather than keep the driver's words: "Ein-Taste drücken".
   */
  buttonPress: (button: string, phrase: string) => `${button}, ${phrase}`,
};
