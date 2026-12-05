import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { cases, type EvalCase } from "./assistant-cases.js";
import { grade, type Graded, type ToolCall } from "./assistant-grade.js";
import { evalHome, modelFromEnvironment, modelName } from "./assistant-home.js";

// The Assistant's behaviour eval: every case in assistant-cases.ts asked of
// the real Assistant in the seeded home, with a real model, on demand and
// never in CI, since it needs a model and takes minutes:
//
//   SANCTUM_EVAL_SOURCE=computer SANCTUM_EVAL_ADDRESS=192.168.1.40 \
//   SANCTUM_EVAL_MODEL=qwen3:8b pnpm --filter @meetsanctum/core eval:assistant
//
// SANCTUM_EVAL_SOURCE is computer (Ollama on a computer in the home),
// openrouter, anthropic or openai, with its key in SANCTUM_EVAL_KEY, or fake
// to try the eval itself. SANCTUM_EVAL_ONLY picks cases by id, separated by
// commas. Each run is written to eval/runs (not kept in git); one kept in
// eval/baselines under the model's name is what later runs of that model
// are compared with.

type CaseResult = {
  id: string;
  text: string;
  passed: boolean;
  checks: Graded["checks"];
  reply: string | null;
  replyKind: Graded["replyKind"];
  failed?: string;
  calls: ToolCall[];
  changed: string[];
  ms: number;
  // The model's answers and the tokens they read and wrote; null when one
  // of the Assistant's own sentences answered.
  model: { answers: number; tokens: number; outcome: string } | null;
};

type Report = {
  model: string;
  at: string;
  passed: number;
  cases: CaseResult[];
};

const model = modelFromEnvironment();
const only = process.env.SANCTUM_EVAL_ONLY?.split(",").map((id) => id.trim());
const chosen = only ? cases.filter(({ id }) => only.includes(id)) : cases;
const results: CaseResult[] = [];
const here = dirname(fileURLToPath(import.meta.url));
const slug = modelName(model).replace(/[^a-z0-9.-]+/giu, "-");

async function run(asked: EvalCase): Promise<CaseResult> {
  const home = await evalHome(model, asked.homeLanguage ?? asked.language);
  await home.setUp(asked);
  const before = await home.shown();
  const temperature = asked.expect.temperatureFrom
    ? await home.temperature(asked.expect.temperatureFrom)
    : undefined;
  const answer = await home.ask(asked);
  const after = await home.shown();
  const graded = grade(
    asked,
    before,
    after,
    answer.reply,
    temperature,
    answer.calls,
  );
  return {
    id: asked.id,
    text: asked.text,
    passed: graded.passed && answer.failed === undefined,
    checks: graded.checks,
    reply: answer.reply?.text ?? null,
    replyKind: graded.replyKind,
    ...(answer.failed === undefined ? {} : { failed: answer.failed }),
    calls: answer.calls,
    changed: graded.changed,
    ms: answer.ms,
    model: answer.model,
  };
}

function terminalText(value: string) {
  return value.replace(
    /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

describe(`the Assistant with ${terminalText(modelName(model))}`, () => {
  it.each(chosen)(
    "$id: $text",
    async (asked) => {
      const started = Date.now();
      const result = await run(asked).catch((error: unknown): CaseResult => ({
        id: asked.id,
        text: asked.text,
        passed: false,
        checks: [],
        reply: null,
        replyKind: "none",
        failed: error instanceof Error ? error.message : String(error),
        calls: [],
        changed: [],
        ms: Date.now() - started,
        model: null,
      }));
      results.push(result);
      expect(
        result.failed === undefined ? undefined : terminalText(result.failed),
      ).toBeUndefined();
      expect(
        result.checks
          .filter(({ passed }) => !passed)
          .map(({ name, why }) => terminalText(`${name}: ${why}`)),
      ).toEqual([]);
    },
    // A model in the home may take its time over each of its answers.
    600_000,
  );

  afterAll(async () => {
    if (results.length === 0) return;
    const report: Report = {
      model: modelName(model),
      at: new Date().toISOString(),
      passed: results.filter(({ passed }) => passed).length,
      cases: results,
    };
    const file = join(
      here,
      "runs",
      `${report.at.replace(/:/gu, "-")}-${slug}.json`,
    );
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Written to ${terminalText(file)}`);
    console.log(summary(report, await baseline()));
  });
});

const baselineSchema = z.object({
  at: z.string(),
  cases: z.array(z.object({ id: z.string(), passed: z.boolean() })),
});

async function baseline() {
  const file = join(here, "baselines", `${slug}.json`);
  const text = await readFile(file, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw new Error(
        terminalText(`Could not read baseline ${file}: ${error.message}`),
      );
    },
  );
  if (text === undefined) return undefined;
  try {
    return baselineSchema.parse(JSON.parse(text));
  } catch (error) {
    throw new Error(terminalText(`Invalid baseline ${file}: ${String(error)}`));
  }
}

/** The run in a few lines, and what changed since the baseline. */
function summary(
  report: Report,
  kept: z.infer<typeof baselineSchema> | undefined,
) {
  const lines = [
    `${terminalText(report.model)}: ${report.passed} of ${report.cases.length} cases passed`,
  ];
  const answers = report.cases.flatMap(({ model }) => (model ? [model] : []));
  const answered = answers.filter(({ outcome }) => outcome === "ok");
  if (answered.length > 0) {
    const tokens = answered.reduce((sum, each) => sum + each.tokens, 0);
    lines.push(
      `The model answered ${answered.length} cases, with ${Math.round(tokens / answered.length)} tokens a case on average.`,
    );
  }
  const failed = answers.length - answered.length;
  if (failed > 0) lines.push(`Model attempts that failed: ${failed}.`);
  for (const result of report.cases.filter(({ passed }) => !passed)) {
    const why =
      result.failed ??
      result.checks
        .filter(({ passed }) => !passed)
        .map(({ name, why }) => `${name}: ${why}`)
        .join("; ");
    lines.push(terminalText(`  ✗ ${result.id}: ${why}`));
  }
  if (kept) {
    const before = new Map(kept.cases.map((each) => [each.id, each.passed]));
    for (const result of report.cases) {
      const was = before.get(result.id);
      if (was === undefined || was === result.passed) continue;
      lines.push(
        terminalText(
          `  ${result.passed ? "now passes" : "now fails"}: ${result.id} (baseline ${kept.at})`,
        ),
      );
    }
  }
  return lines.join("\n");
}
