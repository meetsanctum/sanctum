import type { DriverManifestInfo } from "./device-problems.js";
import type { StaticManifest } from "./index.js";
import type { Localized } from "./localized.js";

function mapValues<Value, Next>(
  record: Readonly<Record<string, Value>>,
  change: (value: Value, id: string) => Next,
): Record<string, Next> {
  return Object.fromEntries(
    Object.entries(record).map(([id, value]) => [id, change(value, id)]),
  );
}

export function mapDriverWords(
  driver: NonNullable<StaticManifest["driver"]>,
  pick: (words: Localized, path: string) => string,
): DriverManifestInfo {
  const { problems, questions, refusals, addHelp, ...rest } = driver;
  const refusalsAt = (codes: Readonly<Record<string, Localized>>, at: string) =>
    mapValues(codes, (words, code) => pick(words, `${at}.refusals.${code}`));
  return {
    ...rest,
    ...(problems && {
      problems: mapValues(problems, ({ words, repair }, id) => {
        const at = `driver.problems.${id}`;
        if (!repair) return { words: pick(words, `${at}.words`) };
        const { help, ...steps } = repair;
        return {
          words: pick(words, `${at}.words`),
          repair: {
            ...steps,
            ...(help !== undefined && {
              help: pick(help, `${at}.repair.help`),
            }),
          },
        };
      }),
    }),
    ...(questions && {
      questions: mapValues(
        questions,
        ({ label, help, placeholder, lasts, refusals, ...kind }, id) => {
          const at = `driver.questions.${id}`;
          return {
            ...kind,
            label: pick(label, `${at}.label`),
            ...(help !== undefined && { help: pick(help, `${at}.help`) }),
            ...(placeholder !== undefined && {
              placeholder: pick(placeholder, `${at}.placeholder`),
            }),
            refusals: refusalsAt(refusals, at),
            ...(lasts && {
              lasts: {
                ...lasts,
                again: pick(lasts.again, `${at}.lasts.again`),
              },
            }),
          };
        },
      ),
    }),
    ...(refusals && { refusals: refusalsAt(refusals, "driver") }),
    ...(addHelp !== undefined && { addHelp: pick(addHelp, "driver.addHelp") }),
  };
}
