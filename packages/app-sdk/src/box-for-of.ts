import ts from "typescript";

// QuickJS-ng cannot compile a generator that yields inside the head of a
// `for…of` loop, as in `for (const x of yield list())`, which is what an
// `await` there is compiled to: it reports "stack underflow" for the whole
// script. The head's expression moves into a constant before the loop.

const yields = (node: ts.Node): boolean =>
  ts.isYieldExpression(node) ||
  (!ts.isFunctionLike(node) && !!ts.forEachChild(node, yields));

export function liftForOfHeads(code: string): string {
  const source = ts.createSourceFile(
    "box.js",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  let found = false;
  const result = ts.transform(source, [
    (context) => {
      const { factory } = context;
      const visit = (node: ts.Node): ts.Node => {
        // A loop's labels stay directly on it, so they are taken with it.
        let loop = node;
        while (ts.isLabeledStatement(loop)) loop = loop.statement;
        if (!ts.isForOfStatement(loop) || !yields(loop.expression))
          return ts.visitEachChild(node, visit, context);
        found = true;
        const head = factory.createUniqueName("head");
        const rebuilt = (statement: ts.Statement): ts.Statement => {
          if (ts.isLabeledStatement(statement))
            return factory.updateLabeledStatement(
              statement,
              statement.label,
              rebuilt(statement.statement),
            );
          const forOf = statement as ts.ForOfStatement;
          return factory.updateForOfStatement(
            forOf,
            forOf.awaitModifier,
            ts.visitNode(forOf.initializer, visit) as ts.ForInitializer,
            head,
            ts.visitNode(forOf.statement, visit) as ts.Statement,
          );
        };
        const value = ts.visitNode(loop.expression, visit) as ts.Expression;
        return factory.createBlock(
          [
            factory.createVariableStatement(
              undefined,
              factory.createVariableDeclarationList(
                [
                  factory.createVariableDeclaration(
                    head,
                    undefined,
                    undefined,
                    value,
                  ),
                ],
                ts.NodeFlags.Const,
              ),
            ),
            rebuilt(node as ts.Statement),
          ],
          true,
        );
      };
      return (root) => ts.visitNode(root, visit) as ts.SourceFile;
    },
  ]);
  return found ? ts.createPrinter().printFile(result.transformed[0]!) : code;
}
