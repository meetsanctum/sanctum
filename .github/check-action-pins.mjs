import { readdirSync, readFileSync } from "node:fs";
import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
} from "yaml";

const workflows = ".github/workflows";

for (const name of readdirSync(workflows)) {
  if (!/\.ya?ml$/.test(name)) continue;
  const file = `${workflows}/${name}`;
  const lineCounter = new LineCounter();
  const document = parseDocument(readFileSync(file, "utf8"), { lineCounter });
  if (document.errors.length) {
    for (const error of document.errors)
      console.error(`${file}: ${error.message}`);
    process.exitCode = 1;
    continue;
  }

  const resolve = (node) => (isAlias(node) ? node.resolve(document) : node);

  function checkUses(mapping) {
    const reference = mapping.get("uses", true);
    if (reference === undefined) return;
    const scalar = resolve(reference);
    const action = isScalar(scalar) ? scalar.value : null;
    if (typeof action === "string" && action.startsWith("./")) return;
    const pinned = typeof action === "string" && /@[\da-f]{40}$/i.test(action);
    const versioned = /^v?\d+(?:\.\d+)*(?:[-+][\w.+-]+)?(?:\s|$)/.test(
      reference.comment?.trim() ?? "",
    );
    if (!pinned || !versioned) {
      const { line } = lineCounter.linePos(reference.range[0]);
      console.error(
        `${file}:${line}: Pin ${action ?? "uses"} to a full commit SHA and add an inline version comment.`,
      );
      process.exitCode = 1;
    }
  }

  const jobs = resolve(document.get("jobs", true));
  if (!isMap(jobs)) continue;
  for (const { value } of jobs.items) {
    const job = resolve(value);
    if (!isMap(job)) continue;
    checkUses(job);
    const steps = resolve(job.get("steps", true));
    if (!isSeq(steps)) continue;
    for (const item of steps.items) {
      const step = resolve(item);
      if (isMap(step)) checkUses(step);
    }
  }
}
