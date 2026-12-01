import { describe, expect, expectTypeOf, it } from "vitest";

import {
  assertDriverProblems,
  defineApp,
  answersTo,
  isDeclaredAddRefusal,
  isDeclaredRefusal,
  pickAsking,
  pickDriverWords,
  pickFound,
  pickManifest,
  pickProblem,
  shownProblem,
  shownRefusals,
  shownQuestions,
  toStaticManifest,
  type AppDefinition,
  type DeviceAsking,
  type Localized,
} from "../src/index.js";

// A driver's declared problems and questions: checked as the app is
// defined, carried by its static manifest, and shown with a device.

const questions = {
  key: {
    label: "Encryption key",
    kind: "secret",
    placeholder: "44 characters, ending in =",
    refusals: { wrongKey: "That key doesn't match." },
  },
} as const;
const problems = {
  keyMismatch: {
    words: "Its encryption key doesn't match",
    repair: { help: "Enter the key from its configuration.", asks: ["key"] },
  },
  loose: { words: "Its plug is loose" },
};
const repair = async () => undefined;

function example(
  driver: Partial<NonNullable<AppDefinition["driver"]>>,
  core = "^2.0.0",
) {
  return defineApp({
    id: "sanctum.example",
    name: "Example",
    version: "0.1.0",
    core,
    permissions: [{ id: "devices.register", reason: "For the test." }],
    actions: [],
    events: [],
    driver: { command: async () => undefined, ...driver },
  });
}

describe("a driver's problems", () => {
  it("are carried by its static manifest with the repair hook", () => {
    const manifest = toStaticManifest(example({ problems, questions, repair }));

    expect(manifest.driver).toEqual({
      hooks: ["command", "repair"],
      problems,
      questions,
    });
    expect(toStaticManifest(example({})).driver).toEqual({
      hooks: ["command"],
    });
  });

  it.each([
    [
      "words over 100 characters",
      { problems: { long: { words: "x".repeat(101) } } },
    ],
    [
      "words padded past 100 characters",
      { problems: { long: { words: " ".repeat(100) + "x" } } },
    ],
    [
      "an id that isn't camelCase",
      { problems: { "key-mismatch": { words: "No" } } },
    ],
    [
      "a question's refusal with an invalid id",
      {
        questions: {
          key: { ...questions.key, refusals: { "wrong-key": "Try again." } },
        },
      },
    ],
    [
      "a repair asking what it doesn't declare",
      {
        problems: { broken: { words: "Broken", repair: { asks: ["code"] } } },
        repair,
      },
    ],
    [
      "a repair asking an inherited property instead of a declared question",
      {
        problems: {
          broken: { words: "Broken", repair: { asks: ["toString"] } },
        },
        repair,
      },
    ],
    ["a repair without the hook", { problems, questions }],
    [
      "the hook without a repair",
      { problems: { loose: problems.loose }, repair },
    ],
    [
      "a question of another kind",
      {
        problems,
        questions: { key: { ...questions.key, kind: "number" } },
        repair,
      },
    ],
    ["why adding asks, left empty", { addHelp: "  " }],
    ["why adding asks, over 300 characters", { addHelp: "x".repeat(301) }],
  ])("refuses %s", (_what, driver) => {
    expect(() => assertDriverProblems(driver as never)).toThrow();
    expect(() => example(driver as never)).toThrow();
  });

  it("are shown with what Repair asks, and none for one no longer declared", () => {
    const driver = { problems, questions };

    expect(shownProblem(driver, "keyMismatch")).toEqual({
      id: "keyMismatch",
      words: "Its encryption key doesn't match",
      repair: {
        help: "Enter the key from its configuration.",
        asks: [
          {
            id: "key",
            label: "Encryption key",
            kind: "secret",
            length: null,
            help: null,
            placeholder: "44 characters, ending in =",
            refusals: { wrongKey: "That key doesn't match." },
            lasts: null,
          },
        ],
      },
    });
    expect(shownProblem(driver, "loose")?.repair).toBeNull();
    expect(shownProblem(driver, "gone")).toBeNull();
    expect(shownProblem(driver, "toString")).toBeNull();
  });
});

describe("a driver's refusals of adding", () => {
  it("are checked as the app is defined and carried by its static manifest", () => {
    const refusals = { notWaiting: "It stopped waiting for a key." };

    expect(toStaticManifest(example({ refusals })).driver).toMatchObject({
      refusals,
    });
    expect(toStaticManifest(example({})).driver).not.toHaveProperty("refusals");
    expect(() => example({ refusals: { notWaiting: "" } })).toThrow(
      "A driver's refusals",
    );
    expect(() => example({ refusals: { "not-waiting": "Words." } })).toThrow(
      "A driver's refusals",
    );
  });
});

describe("answers to what's asked", () => {
  const asks = shownProblem({ problems, questions }, "keyMismatch")!.repair!
    .asks;

  it("are one for each question asked, as typed", () => {
    expect(answersTo(asks, { key: " a key= " })).toEqual({
      key: " a key= ",
    });
    expect(answersTo(asks, {})).toBeNull();
    expect(answersTo(asks, { key: "" })).toBeNull();
    expect(answersTo(asks, { key: "k", other: "x" })).toBeNull();
    expect(answersTo(asks, { key: "x".repeat(4_097) })).toBeNull();
    expect(answersTo([], {})).toEqual({});
  });

  it("are refused only as the question declares", () => {
    expect(
      isDeclaredRefusal(asks, { question: "key", refusal: "wrongKey" }),
    ).toBe(true);
    expect(
      isDeclaredRefusal(asks, { question: "key", refusal: "tooShort" }),
    ).toBe(false);
    expect(
      isDeclaredRefusal(asks, { question: "name", refusal: "wrongKey" }),
    ).toBe(false);
    expect(
      isDeclaredRefusal([], { question: "key", refusal: "wrongKey" }),
    ).toBe(false);
  });

  it("are refused, in adding, as a question or the driver declares", () => {
    const refusals = shownRefusals({
      refusals: { notWaiting: "It stopped waiting for a key." },
    });

    expect(refusals).toEqual({ notWaiting: "It stopped waiting for a key." });
    expect(
      isDeclaredAddRefusal(asks, refusals, {
        question: "key",
        refusal: "wrongKey",
      }),
    ).toBe(true);
    expect(isDeclaredAddRefusal([], refusals, { refusal: "notWaiting" })).toBe(
      true,
    );
    // A question's refusal is no refusal of adding at all, nor the other way.
    expect(isDeclaredAddRefusal(asks, refusals, { refusal: "wrongKey" })).toBe(
      false,
    );
    expect(
      isDeclaredAddRefusal(asks, refusals, {
        question: "key",
        refusal: "notWaiting",
      }),
    ).toBe(false);
    expect(
      isDeclaredAddRefusal([], refusals, { refusal: "notWaiting", extra: 1 }),
    ).toBe(false);
  });

  it("are asked in the driver's words, leaving out what it no longer declares", () => {
    expect(shownQuestions({ questions }, ["gone", "key"])).toEqual(asks);
    expect(shownQuestions({ questions }, ["toString"])).toEqual([]);
    expect(shownQuestions(null, ["key"])).toEqual([]);
  });
});

describe("a driver's words in several languages", () => {
  const german = {
    problems: {
      keyMismatch: {
        words: {
          en: "Its encryption key doesn't match",
          de: "Sein Schlüssel passt nicht",
        },
        repair: {
          help: { en: "Enter the key.", de: "Gib den Schlüssel ein." },
          asks: ["key"],
        },
      },
    },
    questions: {
      key: {
        label: { en: "Encryption key", de: "Schlüssel" },
        kind: "code",
        length: 6,
        placeholder: { en: "Six digits", de: "Sechs Ziffern" },
        lasts: {
          seconds: 30,
          again: { en: "Show a new code", de: "Neuer Code" },
        },
        // A refusal's id may be a language's.
        refusals: { en: { en: "That code is old.", de: "Der Code ist alt." } },
      },
    },
    refusals: {
      en: "Pairing is closed.",
      tooLate: { en: "It stopped waiting.", de: "Sie wartet nicht mehr." },
    },
    addHelp: {
      en: " Pairing takes a code. ",
      de: " Koppeln braucht einen Code. ",
    },
    repair,
    add: async () => undefined,
  } as const;

  it("stay in the manifest in each language, and reach a client in one", () => {
    const manifest = toStaticManifest(example(german, "^2.2.0"));
    expect(manifest.driver?.addHelp).toEqual({
      en: "Pairing takes a code.",
      de: "Koppeln braucht einen Code.",
    });
    expect(pickManifest(manifest, "de").driver).toMatchObject({
      problems: {
        keyMismatch: {
          words: "Sein Schlüssel passt nicht",
          repair: { help: "Gib den Schlüssel ein.", asks: ["key"] },
        },
      },
      questions: {
        key: {
          label: "Schlüssel",
          placeholder: "Sechs Ziffern",
          lasts: { seconds: 30, again: "Neuer Code" },
          refusals: { en: "Der Code ist alt." },
        },
      },
      refusals: { en: "Pairing is closed.", tooLate: "Sie wartet nicht mehr." },
      addHelp: "Koppeln braucht einen Code.",
    });
  });

  it.each(["^2.1.0", "^2.2.0 || ~2.1.0", "any"])(
    "refuses localized driver words with core range %s",
    (core) => {
      expect(() => example(german, core)).toThrow(/requires app API 2\.2\.0/);
    },
  );

  it("requires the same app API for English in a translation object", () => {
    const driver = {
      problems: { loose: { words: { en: "Its plug is loose" } } },
    };
    expect(() => example(driver)).toThrow(/requires app API 2\.2\.0/);
    expect(toStaticManifest(example(driver, ">=2.2.0 <3")).core).toBe(
      ">=2.2.0 <3",
    );
  });

  it("picks a refusal named en as an entry in the refusal record", () => {
    const driver = pickDriverWords(
      { hooks: ["command"], refusals: { en: "Pairing is closed." } },
      "de",
    );
    expectTypeOf(driver.refusals).toEqualTypeOf<
      Readonly<Record<string, string>> | undefined
    >();
    expect(driver.refusals).toEqual({ en: "Pairing is closed." });
  });

  it("are shown with a device and a found device in one language", () => {
    const shown = shownProblem(german, "keyMismatch")!;
    expect(pickProblem(shown, "de")).toEqual({
      id: "keyMismatch",
      words: "Sein Schlüssel passt nicht",
      repair: {
        help: "Gib den Schlüssel ein.",
        asks: [
          {
            id: "key",
            label: "Schlüssel",
            kind: "code",
            length: 6,
            help: null,
            placeholder: "Sechs Ziffern",
            refusals: { en: "Der Code ist alt." },
            lasts: { seconds: 30, again: "Neuer Code" },
          },
        ],
      },
    });
    expect(pickProblem(shown, "en").words).toBe(
      "Its encryption key doesn't match",
    );
    const found = pickFound(
      {
        driver: "sanctum.example",
        key: "tv-1",
        name: "TV",
        description: null,
        type: null,
        asks: shownQuestions(german, ["key"]),
        later: [],
        help: { en: "Pairing takes a code." },
        refusals: shownRefusals(german),
        refusal: null,
      },
      "de",
    );
    expect(found).toMatchObject({
      asks: [{ label: "Schlüssel" }],
      // English where the driver has none in German.
      help: "Pairing takes a code.",
      refusals: { tooLate: "Sie wartet nicht mehr." },
    });
    const stored: DeviceAsking<Localized> = {
      attempt: "a",
      step: 1,
      asks: shownQuestions(german, ["key"]),
      withinMs: 1_000,
      lastsMs: null,
    };
    const asking = pickAsking(stored, "de");
    expectTypeOf(asking).toEqualTypeOf<DeviceAsking>();
    expect(asking).toMatchObject({ asks: [{ label: "Schlüssel" }] });
  });

  it("need English, in languages Sanctum knows", () => {
    expect(() =>
      assertDriverProblems({
        problems: { loose: { words: { de: "Locker" } as never } },
      }),
    ).toThrow(/A driver's problems/);
    expect(() =>
      assertDriverProblems({
        questions: {
          key: {
            label: { en: "Key", fr: "Clé" } as never,
            kind: "text",
            refusals: {},
          },
        },
      }),
    ).toThrow(/A driver's questions/);
    expect(() =>
      assertDriverProblems({ refusals: { tooLate: { en: " " } } }),
    ).toThrow(/A driver's refusals/);
    expect(() =>
      assertDriverProblems({
        addHelp: { en: "Takes a code.", de: "" },
        add: async () => undefined,
      }),
    ).toThrow(/addHelp/);
  });
});
