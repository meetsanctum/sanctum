import lt from "semver/functions/lt.js";
import minVersion from "semver/ranges/min-version.js";
import validRange from "semver/ranges/valid.js";
import { z } from "zod";

import type { DriverAsked } from "./device-asking.js";
import { deviceKey } from "./devices.js";
import type { StaticManifest } from "./index.js";
import type { Language } from "./languages.js";
import {
  eachTranslation,
  localizedSchema,
  picked,
  type Localized,
  type Picked,
} from "./localized.js";

// What can be wrong with a driver's device, in words the driver declares in
// its manifest, and what setting it right asks. A driver names one of its
// problems for a device (ctx.devices.problem), the core keeps it with the
// device, and Needs attention leads the device's row with its words. Where
// the problem says how, Repair asks the driver's declared questions and
// hands the answers to driver.repair, which sets the device right or
// refuses an answer by one of that question's declared refusals. Adding a
// device the driver found asks its questions the same way (found-devices.ts).
// The words are all declared, never made up as the driver goes, so an answer
// typed into a field can't end up in a message, a log or the activity log.
// Adding and repairing may also ask once they've started, of the questions
// declared for it (device-asking.ts). The words come in English and, where the
// driver has them, other languages: the core keeps every language with a
// device or a found device and picks one as it shows them.

/** What a driver may ask someone adding or repairing one of its devices, such as a device's encryption key. */
export type DriverQuestion = {
  /** What the field is called: "Encryption key". */
  readonly label: Localized;
  /**
   * How long the device keeps what it showed for this question, in seconds
   * from when the driver asks it, 10 to 120, and the words of the button
   * that has it show a new one once that time is up: "Show a new code".
   */
  readonly lasts?: { readonly seconds: number; readonly again: Localized };
  /** Where to find the answer, under the field. */
  readonly help?: Localized;
  readonly placeholder?: Localized;
  /**
   * Why the driver may refuse an answer, by its own code, in the words the
   * field then shows: "That key doesn't match…".
   */
  readonly refusals: Readonly<Record<string, Localized>>;
} & (
  | {
      /** Digits a device shows, typed on a number pad and shown as typed. */
      readonly kind: "code";
      /** How many digits a code has, 1 to 12. */
      readonly length: number;
    }
  | {
      /** A secret answer goes only to the driver and the field empties once it's done. */
      readonly kind: "secret" | "text";
      readonly length?: never;
    }
);

/** Something that can be wrong with one of a driver's devices. */
export type DriverProblem = {
  /** What's wrong, leading the device's row: "Its encryption key doesn't match". */
  readonly words: Localized;
  /**
   * How Repair sets it right: what its dialog says, and the questions it
   * asks, which may be none. Without it, the device has no Repair.
   */
  readonly repair?: {
    readonly help?: Localized;
    readonly asks: readonly string[];
    /**
     * What repairing may ask once it has started, by id, such as a code
     * the device shows only then (device-asking.ts).
     */
    readonly later?: readonly string[];
  };
};

/** What the core asks of a driver to set one of its devices right (driver.repair). */
export type DriverRepair = {
  /** The device, by the driver's own key. */
  key: string;
  /** The device's id in the core. */
  device: string;
  /** The problem it's repairing. */
  problem: string;
  /** An answer to each question the repair, or its last step, asks, by its id. */
  answers: Record<string, string>;
  /**
   * Which attempt this is, where the repair may ask once it has started: a
   * new one means starting afresh, dropping whatever an earlier one left.
   */
  attempt?: string;
  /** The question whose time is up, when someone asks for it again, with no answers. */
  again?: string;
};

/**
 * Nothing once the device is set right, the question whose answer the
 * driver refused and the refusal it declares for it, or what it asks next
 * (device-asking.ts). The driver clears the problem itself
 * (ctx.devices.problem) once the device shows it's right.
 */
export type DriverRepairResult =
  void | { refused: { question: string; refusal: string } } | DriverAsked;

/**
 * A question as the core shows it with a device's problem or a found device:
 * in one language, or as the core keeps it, in each the driver has.
 */
export type DeviceQuestion<Text extends Localized = string> = {
  id: string;
  label: Text;
  kind: "secret" | "text" | "code";
  /** A code's digits. */
  length: number | null;
  help: Text | null;
  placeholder: Text | null;
  refusals: Record<string, Text>;
  /** How long the device keeps it, and the words that ask for it again. */
  lasts: { seconds: number; again: Text } | null;
};

/**
 * What's wrong with a device, as its driver declares it: in one language, or
 * as the core keeps it with the device, in each the driver has.
 */
export type DeviceProblem<Text extends Localized = string> = {
  id: string;
  words: Text;
  /** What Repair says and asks, or null where the device has no Repair. */
  repair: { help: Text | null; asks: DeviceQuestion<Text>[] } | null;
};

/** What a driver says is wrong with one of its devices, by its key: one of its problems, or null once nothing is. */
export const deviceProblemReport = z.object({
  key: deviceKey,
  problem: z.string().min(1).max(64).nullable(),
});
export type DeviceProblemReport = z.infer<typeof deviceProblemReport>;

/** A problem's, question's or refusal's id: such as keyMismatch. */
export const problemId = /^[a-z][A-Za-z0-9]{0,63}$/;
/** The longest a problem's words are, as they lead a device's row. */
export const maxProblemWords = 100;
/** The longest an answer is, in bytes of UTF-8. */
export const maxAnswerBytes = 4_096;
/** The most questions a driver declares, and so the most one thing asks. */
export const maxQuestions = 8;

const maxProblems = 32;
const maxRefusals = 8;

const text = (max: number) => z.string().max(max).trim().min(1);
const words = (max: number) => localizedSchema(text(max));
const ids = <T extends z.ZodType>(value: T, max: number) =>
  z
    .unknown()
    // Check the original keys before the record parser can discard any.
    .refine(
      (record) =>
        typeof record === "object" &&
        record !== null &&
        Object.getOwnPropertyNames(record).every((id) => problemId.test(id)),
      "use a valid id for every entry",
    )
    .pipe(
      z
        .record(z.string().regex(problemId), value)
        .refine((record) => Object.keys(record).length <= max, {
          message: `at most ${max}`,
        }),
    );

/** The most digits a code has. */
export const maxCodeLength = 12;

const questionIds = z.array(z.string().regex(problemId)).max(maxQuestions);

const questionShape = z
  .strictObject({
    label: words(60),
    kind: z.enum(["secret", "text", "code"]),
    length: z.number().int().min(1).max(maxCodeLength).optional(),
    help: words(300).optional(),
    placeholder: words(60).optional(),
    refusals: ids(words(200), maxRefusals),
    lasts: z
      .strictObject({
        seconds: z.number().int().min(10).max(120),
        again: words(60),
      })
      .optional(),
  })
  .refine(
    (question) =>
      (question.kind === "code") === (question.length !== undefined),
    "a code, and only a code, says its length",
  );

const problemShape = z.strictObject({
  words: words(maxProblemWords),
  repair: z
    .strictObject({
      help: words(300).optional(),
      asks: questionIds,
      later: questionIds.optional(),
    })
    .optional(),
});

/** The hooks whose presence goes with what a driver declares. */
const declaredHooks = ["repair", "add", "cancelAdd", "cancelRepair"] as const;
type DeclaredHook = (typeof declaredHooks)[number];

type DriverWithProblems = {
  readonly problems?: Readonly<Record<string, DriverProblem>>;
  readonly questions?: Readonly<Record<string, DriverQuestion>>;
  readonly refusals?: Readonly<Record<string, Localized>>;
  readonly addLater?: readonly string[];
  readonly addHelp?: Localized;
} & { readonly [hook in DeclaredHook]?: unknown };

/**
 * Checks a driver's problems and questions: each declared once with its
 * words, a repair or adding asking only questions it declares, driver.repair
 * there exactly when some problem has a repair, and each cancel hook there
 * exactly when what it ends may ask once it has started.
 */
export function assertDriverProblems(
  driver: DriverWithProblems,
  // A static manifest names its hooks rather than carrying their functions.
  hooks?: readonly string[],
) {
  const has = (hook: DeclaredHook) =>
    hooks ? hooks.includes(hook) : driver[hook] !== undefined;
  const problems = ids(problemShape, maxProblems).safeParse(
    driver.problems ?? {},
  );
  if (!problems.success) {
    throw new Error(`A driver's problems: ${z.prettifyError(problems.error)}`);
  }
  const questions = ids(questionShape, maxQuestions).safeParse(
    driver.questions ?? {},
  );
  if (!questions.success) {
    throw new Error(
      `A driver's questions: ${z.prettifyError(questions.error)}`,
    );
  }
  const refusals = ids(words(200), maxRefusals).safeParse(
    driver.refusals ?? {},
  );
  if (!refusals.success) {
    throw new Error(`A driver's refusals: ${z.prettifyError(refusals.error)}`);
  }
  const declared = (what: string, asks: readonly string[]) => {
    if (new Set(asks).size !== asks.length) {
      throw new Error(`${what} asks a question twice`);
    }
    for (const question of asks) {
      if (!Object.hasOwn(questions.data, question)) {
        throw new Error(
          `${what} asks ${question}, which the driver doesn't declare`,
        );
      }
    }
  };
  let repairs = false;
  let repairsAsk = false;
  for (const [id, problem] of Object.entries(problems.data)) {
    if (!problem.repair) continue;
    repairs = true;
    declared(`The repair of ${id}`, problem.repair.asks);
    declared(`The repair of ${id}, once started,`, problem.repair.later ?? []);
    repairsAsk ||= (problem.repair.later ?? []).length > 0;
  }
  const addLater = questionIds.safeParse(driver.addLater ?? []);
  if (!addLater.success) {
    throw new Error(
      `What adding asks once started: ${z.prettifyError(addLater.error)}`,
    );
  }
  declared("Adding, once started,", addLater.data);
  if (
    driver.addHelp !== undefined &&
    !words(300).safeParse(driver.addHelp).success
  ) {
    throw new Error(
      "Why adding asks (addHelp) says something, in at most 300 characters",
    );
  }
  const addsAsk = addLater.data.length > 0;
  for (const hook of declaredHooks) {
    if (driver[hook] !== undefined && typeof driver[hook] !== "function") {
      throw new Error(`A driver's ${hook} must be a function`);
    }
  }
  if (repairs !== has("repair")) {
    throw new Error(
      "A driver has a repair function exactly when one of its problems has a repair",
    );
  }
  if (addsAsk && !has("add")) {
    throw new Error("A driver that asks once adding has started can add");
  }
  if (addsAsk !== has("cancelAdd")) {
    throw new Error(
      "A driver has a cancelAdd function exactly when adding may ask once started",
    );
  }
  if (repairsAsk !== has("cancelRepair")) {
    throw new Error(
      "A driver has a cancelRepair function exactly when a repair may ask once started",
    );
  }
}

const localizedDriverApi = "2.2.0";

/** Translation objects in a driver's manifest require a core that can read them. */
export function assertDriverWordsApi(driver: DriverWithProblems, core: string) {
  const words: (Localized | undefined)[] = [
    driver.addHelp,
    ...Object.values(driver.refusals ?? {}),
    ...Object.values(driver.problems ?? {}).flatMap((problem) => [
      problem.words,
      problem.repair?.help,
    ]),
    ...Object.values(driver.questions ?? {}).flatMap((question) => [
      question.label,
      question.help,
      question.placeholder,
      question.lasts?.again,
      ...Object.values(question.refusals),
    ]),
  ];
  if (!words.some((word) => typeof word === "object")) return;

  const range = validRange(core);
  const minimum = range === null ? null : minVersion(range);
  if (minimum === null || lt(minimum, localizedDriverApi)) {
    throw new Error(
      `A driver with localized words requires app API ${localizedDriverApi} or newer in its core range`,
    );
  }
}

/** A driver's problems and questions as its static manifest carries them, or nothing when it has none. */
export function staticProblems(driver: DriverWithProblems) {
  const problems = driver.problems ?? {};
  const questions = driver.questions ?? {};
  const refusals = driver.refusals ?? {};
  const addLater = driver.addLater ?? [];
  const addHelp =
    driver.addHelp === undefined
      ? undefined
      : eachTranslation(driver.addHelp, (each) => each.trim());
  return {
    ...(Object.keys(problems).length > 0
      ? { problems: JSON.parse(JSON.stringify(problems)) as typeof problems }
      : {}),
    ...(Object.keys(questions).length > 0
      ? {
          questions: JSON.parse(JSON.stringify(questions)) as typeof questions,
        }
      : {}),
    ...(Object.keys(refusals).length > 0 ? { refusals: { ...refusals } } : {}),
    ...(addLater.length > 0 ? { addLater: [...addLater] } : {}),
    ...(addHelp ? { addHelp } : {}),
  };
}

/**
 * Why a driver may refuse adding a device whatever it's asked, as the core
 * shows it with a found device, from what its static manifest says.
 */
export function shownRefusals(
  driver: DriverWithProblems | null | undefined,
): Record<string, Localized> {
  return { ...(driver?.refusals ?? {}) };
}

/**
 * The questions a driver declares by these ids, as the core shows them, in
 * that order, from what its static manifest says. One it declares no more,
 * as after a version that dropped it, is left out.
 */
export function shownQuestions(
  driver: DriverWithProblems | null | undefined,
  ids: readonly string[],
): DeviceQuestion<Localized>[] {
  const questions = driver?.questions ?? {};
  return ids.flatMap((question) => {
    const asked = Object.hasOwn(questions, question)
      ? questions[question]
      : undefined;
    return asked
      ? [
          {
            id: question,
            label: asked.label,
            kind: asked.kind,
            length: asked.length ?? null,
            help: asked.help ?? null,
            placeholder: asked.placeholder ?? null,
            refusals: { ...asked.refusals },
            lasts: asked.lasts
              ? { seconds: asked.lasts.seconds, again: asked.lasts.again }
              : null,
          },
        ]
      : [];
  });
}

/**
 * One of a driver's declared problems as the core shows it with a device,
 * from what its static manifest says, or null when it declares none by that
 * id, as after a version that dropped it.
 */
export function shownProblem(
  driver: DriverWithProblems | null | undefined,
  id: string,
): DeviceProblem<Localized> | null {
  const problem = Object.hasOwn(driver?.problems ?? {}, id)
    ? driver!.problems![id]
    : undefined;
  if (!problem) return null;
  return {
    id,
    words: problem.words,
    repair: problem.repair
      ? {
          help: problem.repair.help ?? null,
          asks: shownQuestions(driver, problem.repair.asks),
        }
      : null,
  };
}

/** A question in a language, English where its driver has none in it. */
export function pickQuestion(
  question: DeviceQuestion<Localized>,
  language: Language,
): DeviceQuestion {
  const pick = (words: Localized) => picked(words, language);
  return {
    ...question,
    label: pick(question.label),
    help: question.help === null ? null : pick(question.help),
    placeholder:
      question.placeholder === null ? null : pick(question.placeholder),
    refusals: pickRefusals(question.refusals, language),
    lasts: question.lasts && {
      seconds: question.lasts.seconds,
      again: pick(question.lasts.again),
    },
  };
}

/** Refusals' words in a language, keyed by their ids, which may be "en". */
export function pickRefusals(
  refusals: Readonly<Record<string, Localized>>,
  language: Language,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(refusals).map(([id, words]) => [
      id,
      picked(words, language),
    ]),
  );
}

/** A device's problem in a language, English where its driver has none in it. */
export function pickProblem(
  problem: DeviceProblem<Localized>,
  language: Language,
): DeviceProblem {
  return {
    id: problem.id,
    words: picked(problem.words, language),
    repair: problem.repair && {
      help:
        problem.repair.help === null
          ? null
          : picked(problem.repair.help, language),
      asks: problem.repair.asks.map((each) => pickQuestion(each, language)),
    },
  };
}

const mapValues = <Value, Next>(
  record: Readonly<Record<string, Value>>,
  change: (value: Value) => Next,
): Record<string, Next> =>
  Object.fromEntries(
    Object.entries(record).map(([id, value]) => [id, change(value)]),
  );

/** The driver section a client sees, with its words in one language. */
export type DriverManifestInfo = Omit<
  NonNullable<StaticManifest["driver"]>,
  "problems" | "questions" | "refusals" | "addHelp"
> & {
  problems?: Readonly<Record<string, Picked<DriverProblem>>>;
  questions?: Readonly<Record<string, Picked<DriverQuestion>>>;
  refusals?: Readonly<Record<string, string>>;
  addHelp?: string;
};

/**
 * A driver's declared words in a language, as a manifest's driver section
 * carries them, English where it has none in it.
 */
export function pickDriverWords(
  driver: NonNullable<StaticManifest["driver"]>,
  language: Language,
): DriverManifestInfo {
  const pick = (words: Localized) => picked(words, language);
  const { problems, questions, refusals, addHelp, ...rest } = driver;
  return {
    ...rest,
    ...(problems && {
      problems: mapValues(problems, ({ words, repair }) => {
        if (!repair) return { words: pick(words) };
        const { help, ...steps } = repair;
        return {
          words: pick(words),
          repair: { ...steps, ...(help !== undefined && { help: pick(help) }) },
        };
      }),
    }),
    ...(questions && {
      questions: mapValues(
        questions,
        ({ label, help, placeholder, lasts, refusals, ...kind }) => ({
          ...kind,
          label: pick(label),
          ...(help !== undefined && { help: pick(help) }),
          ...(placeholder !== undefined && { placeholder: pick(placeholder) }),
          refusals: pickRefusals(refusals, language),
          ...(lasts && {
            lasts: { ...lasts, again: pick(lasts.again) },
          }),
        }),
      ),
    }),
    ...(refusals && { refusals: pickRefusals(refusals, language) }),
    ...(addHelp !== undefined && { addHelp: pick(addHelp) }),
  };
}

/**
 * The answers to what is asked: one for each question, and nothing else.
 * Answers are taken as typed, never trimmed, as a key's every character
 * counts. A code is its declared number of ASCII digits, kept as a string so
 * a leading zero stays.
 */
export function answersTo(
  asks: readonly DeviceQuestion<Localized>[],
  answers: unknown,
) {
  const asked = asks.map((question) => question.id);
  const parsed = z
    .record(
      z.string(),
      z
        .string()
        .min(1)
        .refine((answer) => Buffer.byteLength(answer) <= maxAnswerBytes),
    )
    .safeParse(answers);
  if (!parsed.success) return null;
  const given = Object.keys(parsed.data);
  if (
    given.length !== asked.length ||
    asked.some((question) => !Object.hasOwn(parsed.data, question))
  ) {
    return null;
  }
  const isCode = (question: DeviceQuestion<Localized>) =>
    question.kind !== "code" ||
    (/^[0-9]+$/.test(parsed.data[question.id]!) &&
      parsed.data[question.id]!.length === question.length);
  return asks.every(isCode) ? parsed.data : null;
}

/**
 * A driver's refusal to add a device: an answer to one of the questions
 * adding it asks, or adding it at all, in words the driver declares.
 */
export type AddRefusal =
  { question: string; refusal: string } | { refusal: string };

/** Whether a driver refused adding a device in words it declares. */
export function isDeclaredAddRefusal(
  asks: readonly DeviceQuestion<Localized>[],
  refusals: Readonly<Record<string, Localized>>,
  refused: unknown,
): refused is AddRefusal {
  const parsed = z
    .strictObject({ question: z.string().optional(), refusal: z.string() })
    .safeParse(refused);
  if (!parsed.success) return false;
  const { question, refusal } = parsed.data;
  return question === undefined
    ? Object.hasOwn(refusals, refusal)
    : isDeclaredRefusal(asks, { question, refusal });
}

/** Whether a driver's refusal is one the question it names declares, among those asked. */
export function isDeclaredRefusal(
  asks: readonly DeviceQuestion<Localized>[],
  refused: unknown,
): refused is { question: string; refusal: string } {
  const parsed = z
    .object({ question: z.string(), refusal: z.string() })
    .safeParse(refused);
  if (!parsed.success) return false;
  const question = asks.find((each) => each.id === parsed.data.question);
  return (
    question !== undefined &&
    Object.hasOwn(question.refusals, parsed.data.refusal)
  );
}
