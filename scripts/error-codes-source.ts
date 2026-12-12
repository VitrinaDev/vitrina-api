import ts from 'typescript';

// Reads the error catalogue out of the repo-root `src/errors/index.ts` SOURCE
// TEXT, with the TypeScript parser — not an import (that module pulls in the
// error-class hierarchy and its dependency graph, which this package's
// generation step must never take; see generate-types.ts's header) and not a
// regex. The regex this replaced stripped `/* … */` before `//` comments, so
// the line comment "… the owners'/admins' /billing/* still answer." opened a
// "block comment" that ran to the next `*/` 500 lines later: from 2026-10-05
// the generated SDK silently lost every code after that line, and from
// 2026-11-23 (the catalogue became `ERROR_CODES = [...] as const`, vitrina-app
// #8235) the swallowed text held the `ErrorCode` declaration itself, so every
// @vitrina/api publish failed. A parser knows where comments and strings are.
//
// Accepted shapes for `export type ErrorCode`:
//   - `(typeof NAME)[number]`, NAME a `const` array of string literals
//     (optionally `as const` / `satisfies …`) — the current form;
//   - a union of string literals — the form before #8235.
// Anything else fails loudly: a short or empty list must never be generated.

function unwrap(expr: ts.Expression): ts.Expression {
  let e = expr;
  for (;;) {
    if (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e)) {
      e = e.expression;
    } else if (ts.isTypeAssertionExpression(e)) {
      e = e.expression;
    } else {
      return e;
    }
  }
}

function fail(sourcePath: string, message: string): never {
  throw new Error(`[generate-error-codes] ${message} (in ${sourcePath})`);
}

function findTypeAlias(sf: ts.SourceFile, name: string): ts.TypeAliasDeclaration | undefined {
  return sf.statements.find(
    (s): s is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(s) && s.name.text === name,
  );
}

function findConstInitializer(sf: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const s of sf.statements) {
    if (!ts.isVariableStatement(s)) continue;
    for (const d of s.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.name.text === name) return d.initializer;
    }
  }
  return undefined;
}

function codesFromArray(sf: ts.SourceFile, arrayName: string, sourcePath: string): string[] {
  const init = findConstInitializer(sf, arrayName);
  if (!init) fail(sourcePath, `"ErrorCode" indexes "${arrayName}", which is not declared`);
  const arr = unwrap(init);
  if (!ts.isArrayLiteralExpression(arr)) {
    fail(sourcePath, `"${arrayName}" is not an array literal`);
  }
  return arr.elements.map((el) => {
    if (!ts.isStringLiteralLike(el)) {
      fail(
        sourcePath,
        `"${arrayName}" holds a non-string-literal element (${el.getText(sf)}); the generator only reads literals`,
      );
    }
    return el.text;
  });
}

function codesFromType(sf: ts.SourceFile, type: ts.TypeNode, sourcePath: string): string[] {
  // (typeof NAME)[number]
  if (ts.isIndexedAccessTypeNode(type)) {
    let obj = type.objectType;
    while (ts.isParenthesizedTypeNode(obj)) obj = obj.type;
    if (
      ts.isTypeQueryNode(obj) &&
      ts.isIdentifier(obj.exprName) &&
      type.indexType.kind === ts.SyntaxKind.NumberKeyword
    ) {
      return codesFromArray(sf, obj.exprName.text, sourcePath);
    }
  }
  // 'A' | 'B' | …
  const members = ts.isUnionTypeNode(type) ? type.types : [type];
  return members.map((m) => {
    if (!ts.isLiteralTypeNode(m) || !ts.isStringLiteral(m.literal)) {
      fail(sourcePath, `"ErrorCode" has a member the generator cannot read: ${m.getText(sf)}`);
    }
    return m.literal.text;
  });
}

/** Every error code the catalogue declares, in source order. Throws on zero codes or duplicates. */
export function extractErrorCodes(source: string, sourcePath = 'src/errors/index.ts'): string[] {
  const sf = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const alias = findTypeAlias(sf, 'ErrorCode');
  if (!alias) fail(sourcePath, 'could not find "export type ErrorCode"');
  const codes = codesFromType(sf, alias.type, sourcePath);
  if (codes.length === 0) fail(sourcePath, 'the ErrorCode catalogue is empty');
  const duplicates = codes.filter((c, i) => codes.indexOf(c) !== i);
  if (duplicates.length > 0) {
    fail(sourcePath, `duplicate codes extracted: ${duplicates.join(', ')}`);
  }
  return codes;
}
