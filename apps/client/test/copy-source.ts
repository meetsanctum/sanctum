import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The words screens show, as written in the shell's, ui-sdk's and the
// catalog apps' pages' sources, outside their words modules: what the copy
// source test keeps from growing. It reads each file with TypeScript's
// parser and takes as words JSX text and labels, including literal values
// in JSX expressions, and string literals that read
// as a sentence or a name, a capital and then more words ("Turn off the
// lights"), except an error's or a log's.

export const root = fileURLToPath(new URL("../../..", import.meta.url));

function sourcesUnder(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
    .map((path) => `${dir}/${path}`);
}

// An app's pages also draw on helpers outside src/ui. Follow their imports
// within the app's sources so the check includes those helpers.
function appSources(dir: string): Set<string> {
  const sources = new Set(sourcesUnder(dir));
  const screen = new Set(
    [...sources].filter((path) => path.startsWith(`${dir}/ui/`)),
  );
  for (const path of screen) {
    for (const statement of parse(path, readFileSync(join(root, path), "utf8"))
      .statements) {
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        if (clause?.isTypeOnly) continue;
        const names = clause?.namedBindings;
        if (
          !clause?.name &&
          names &&
          ts.isNamedImports(names) &&
          names.elements.length > 0 &&
          names.elements.every((name) => name.isTypeOnly)
        )
          continue;
      } else if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) {
        continue;
      }
      const specifier = statement.moduleSpecifier;
      if (
        !specifier ||
        !ts.isStringLiteral(specifier) ||
        !specifier.text.startsWith(".")
      )
        continue;
      const local = join(dirname(path), specifier.text).replace(/\.js$/, "");
      const found = [
        local,
        `${local}.ts`,
        `${local}.tsx`,
        `${local}/index.ts`,
        `${local}/index.tsx`,
      ].find((candidate) => sources.has(candidate));
      if (found) screen.add(found);
    }
  }
  return screen;
}

/** A words module: words.ts or a feature's *-words.ts, in any language. */
export const isWordsModule = (path: string) =>
  /(^|\/)([\w-]+-)?words(\.[a-z]{2})?\.tsx?$/.test(path);

/** Every source file of the screens, words modules left out. */
export function screenSources(): string[] {
  const catalog = "catalog/apps";
  return [
    ...sourcesUnder("apps/client/src"),
    ...sourcesUnder("packages/ui-sdk/src"),
    ...readdirSync(join(root, catalog), { withFileTypes: true })
      .filter((app) => app.isDirectory())
      .map((app) => `${catalog}/${app.name}/src`)
      .filter((dir) =>
        statSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory(),
      )
      .flatMap((dir) => [...appSources(dir)]),
  ]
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

// Follow expressions that can pass this literal through as their value.
function isJsxCopy(node: ts.Expression): boolean {
  let value = node;
  for (let at = value.parent; at; at = value.parent) {
    if (ts.isJsxAttribute(at)) return labelled.has(at.name.getText());
    if (ts.isJsxExpression(at)) {
      return (
        !ts.isJsxAttribute(at.parent) || labelled.has(at.parent.name.getText())
      );
    }
    if (
      ts.isParenthesizedExpression(at) ||
      ts.isAsExpression(at) ||
      ts.isTypeAssertionExpression(at) ||
      ts.isNonNullExpression(at) ||
      ts.isSatisfiesExpression(at) ||
      (ts.isConditionalExpression(at) && at.condition !== value) ||
      (ts.isBinaryExpression(at) &&
        (at.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
          at.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          (at.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
            at.right === value)))
    ) {
      value = at;
      continue;
    }
    return false;
  }
  return false;
}

// Whether a literal is an error's or a log's: thrown, made into an Error,
// an Error class's own message, a refusal answered to an app's page's code,
// or passed to console or a log function.
function isDiagnostic(node: ts.Node): boolean {
  for (let value = node; value.parent && !ts.isSourceFile(value.parent);) {
    const at = value.parent;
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
    if (
      ts.isCallExpression(at) &&
      at.expression.getText() === "refusal" &&
      at.arguments[1] === value &&
      node.getSourceFile().fileName === "apps/client/src/frames/bridge.ts"
    ) {
      return true;
    }
    if (
      ts.isCallExpression(at) &&
      at.expression.kind === ts.SyntaxKind.SuperKeyword &&
      isErrorClass(at)
    ) {
      return true;
    }
    if (ts.isBlock(at)) return false;
    value = at;
  }
  return false;
}

// Whether a node sits in a class that extends an Error.
function isErrorClass(node: ts.Node) {
  for (let at = node.parent; at; at = at.parent) {
    if (ts.isClassLike(at)) {
      return (at.heritageClauses ?? []).some((clause) =>
        clause.types.some((type) => /Error$/.test(type.expression.getText())),
      );
    }
  }
  return false;
}

/** The words a source file shows, in the order they appear. */
export const wordsIn = (path: string) =>
  wordsInText(path, readFileSync(join(root, path), "utf8"));

function parse(path: string, text: string) {
  return ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

/** The words a file's text shows; the path says whether it holds JSX. */
export function wordsInText(path: string, text: string): string[] {
  const source = parse(path, text);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (hasWord.test(node.text)) found.push(node.text.trim());
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node)
    ) {
      if (
        (isJsxCopy(node) ? hasWord : readsAsWords).test(node.text) &&
        !isDiagnostic(node)
      ) {
        found.push(node.text);
      }
    } else if (ts.isTemplateExpression(node)) {
      const literal = [
        node.head.text,
        ...node.templateSpans.map((span) => span.literal.text),
      ].join("…");
      if (
        (isJsxCopy(node) ? hasWord : readsAsWords).test(literal) &&
        !isDiagnostic(node)
      ) {
        found.push(literal);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
