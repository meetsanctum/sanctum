import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The words screens show, as written in the shell's, ui-sdk's and the
// catalog apps' pages' sources, outside their words modules: what the copy
// source test keeps from growing. It reads each file with TypeScript's
// parser and takes as words JSX text; the label, title, placeholder and alt
// a JSX element is given as a plain string; and string literals that read
// as a sentence or a name, a capital and then more words ("Turn off the
// lights"), except an error's or a log's.

export const root = fileURLToPath(new URL("../../..", import.meta.url));

const uiSources = () => [
  "apps/client/src",
  "packages/ui-sdk/src",
  ...readdirSync(join(root, "catalog/apps"))
    .map((app) => `catalog/apps/${app}/src/ui`)
    .filter((dir) => {
      try {
        return readdirSync(join(root, dir)).length > 0;
      } catch {
        return false;
      }
    }),
];

/** A words module: words.ts, a feature's *-words.ts, or auth's messages.ts. */
export const isWordsModule = (path: string) =>
  /(^|\/)([\w-]+-)?(words|messages)(\.[a-z]{2})?\.tsx?$/.test(path);

/** Every source file of the screens, words modules left out. */
export function screenSources(): string[] {
  return uiSources()
    .flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
        .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
        .map((path) => `${dir}/${path}`),
    )
    .filter((path) => !isWordsModule(path))
    .sort();
}

const labelled = new Set([
  "aria-label",
  "aria-description",
  "title",
  "placeholder",
  "alt",
  "label",
]);
const hasWord = /\p{L}{2}/u;
// A capital, then another word after a space: "Turn off", "Office Light".
const readsAsWords = /^\p{Lu}\p{Ll}*[\p{L}'’]* [\p{L}\d"“(]/u;

// Whether a literal is an error's or a log's: thrown, made into an Error,
// or passed to console or a log function.
function isDiagnostic(node: ts.Node): boolean {
  for (let at = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    if (ts.isThrowStatement(at)) return true;
    if (ts.isNewExpression(at) && /Error$/.test(at.expression.getText())) {
      return true;
    }
    if (
      ts.isCallExpression(at) &&
      /^(console\.\w+|log|\w+\.log)$/.test(at.expression.getText())
    ) {
      return true;
    }
    if (ts.isBlock(at)) return false;
  }
  return false;
}

/** The words a source file shows, in the order they appear. */
export const wordsIn = (path: string) =>
  wordsInText(path, readFileSync(join(root, path), "utf8"));

/** The words a file's text shows; the path says whether it holds JSX. */
export function wordsInText(path: string, text: string): string[] {
  const source = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (hasWord.test(node.text)) found.push(node.text.trim());
    } else if (
      ts.isJsxAttribute(node) &&
      labelled.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      if (hasWord.test(node.initializer.text)) {
        found.push(node.initializer.text);
      }
      return;
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      readsAsWords.test(node.text) &&
      !isDiagnostic(node)
    ) {
      found.push(node.text);
    } else if (ts.isTemplateExpression(node)) {
      const literal = [
        node.head.text,
        ...node.templateSpans.map((span) => span.literal.text),
      ].join("…");
      if (readsAsWords.test(literal) && !isDiagnostic(node)) {
        found.push(literal);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
