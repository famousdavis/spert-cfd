// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// ACCT26 (T1, U2). With the SDK's own attempts, a transaction that fails on a sign-in token that cannot be renewed (offline for an
// hour) fails an assertion inside the SDK and is NEVER answered. So `runTransaction` is called in two places only, the save queue
// (`send`) and the helper for everything else (`runCloudTransaction`), each with `{ maxAttempts: 1 }`; the retries are theirs.
// Read from the syntax tree: comments do not count, and an alias, a property or a string that names it does.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const SRC = join(__dirname, '..', '..');

/** Every place a source names `runTransaction` outside its import: `<function>:<what it is>`. */
function uses(name: string, text: string): string[] {
  const out: string[] = [];
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node: ts.Node, fn: string): void => {
    if (ts.isFunctionDeclaration(node) && node.name) fn = node.name.text;
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'runTransaction') {
      const up = node.parent;
      const plainImport = ts.isImportSpecifier(up) && !up.propertyName;
      const oneAttempt = ts.isCallExpression(up) && up.expression === node && up.arguments[2]?.getText(file).replace(/\s/g, '') === '{maxAttempts:1}';
      if (!plainImport) out.push(`${fn}:${oneAttempt ? 'one attempt' : ts.SyntaxKind[up.kind]}`);
    }
    ts.forEachChild(node, (child) => visit(child, fn));
  };
  visit(file, '');
  return out;
}

const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
  .map((f) => join(SRC, f));

describe('runTransaction is called by the save queue and by one helper, one attempt each', () => {
  it('nowhere else in src', () => {
    expect(sources.length).toBeGreaterThan(50);
    const found = sources.flatMap((f) => uses(f, readFileSync(f, 'utf8')).map((u) => `${relative(SRC, f)} ${u}`));
    expect(found.sort()).toEqual(['lib/cloud-transaction.ts runCloudTransaction:one attempt', 'lib/firestore-driver.ts send:one attempt']);
  });

  it.each([
    ['the SDK\'s own attempts', 'async function f() { await runTransaction(db, g); }', ['f:CallExpression']],
    ['two attempts', 'function f() { return runTransaction(db, g, { maxAttempts: 2 }); }', ['f:CallExpression']],
    ['an alias', "import { runTransaction as go } from 'firebase/firestore'; go(db, g);", [':ImportSpecifier']],
    ['a property', 'const f = () => fs.runTransaction(db, g);', [':PropertyAccessExpression']],
    ['a string', "fs['runTransaction'](db, g);", [':ElementAccessExpression']],
    ['a comment', '// runTransaction(db, g)\n/* runTransaction */', []],
  ])('it sees %s', (_what, text, want) => {
    expect(uses('x.ts', text)).toEqual(want);
  });
});
