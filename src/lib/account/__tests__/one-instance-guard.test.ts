// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// ACCT26 (v0.27.0), two rules nothing else would hold.
// 1. A session has its own Firestore instance, and every ending replaces it. A module that took `db` from
//    `@/lib/firebase` would go on writing with the page's first one, after a sign-out: so `instance.ts` alone takes it.
// 2. There is no storage mode. A test's stand-in for `useStorage` that still gave one could hold a component to a
//    choice the app no longer has.
// Both are read from the syntax tree: comments do not count.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', '..');
const parse = (name: string, text: string) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const all = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => join(SRC, f));
const isTest = (f: string) => /__tests__|\.test\./.test(f);
const FIREBASE = /(^|\/)firebase$/; // the app's own module, however it is reached; the SDK's are `firebase/…`

/** Does this source take `db` from `lib/firebase`: by name, all of it, or at run time? */
function takesDb(name: string, text: string): boolean {
  let found = false;
  const ours = (node: ts.Node | undefined) => !!node && ts.isStringLiteralLike(node) && FIREBASE.test(node.text);
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && ours(node.moduleSpecifier)) {
      const named = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
      const typesOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
      if (typesOnly) return;
      if (!named || !('elements' in named)) found ||= !!named || ts.isExportDeclaration(node);
      else found ||= named.elements.some((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text === 'db');
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require') && ours(node.arguments[0])) found = true;
    ts.forEachChild(node, visit);
  };
  visit(parse(name, text));
  return found;
}

/** What each `useStorage` given in this source answers with, besides the driver. */
function extrasOfStorage(name: string, text: string): string[] {
  const out: string[] = [];
  const answers = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const p of node.properties) {
        const key = p.name && ts.isIdentifier(p.name) ? p.name.text : ts.SyntaxKind[p.kind];
        if (key !== 'driver') out.push(key);
      }
      return; // what the driver itself holds is the driver's
    }
    ts.forEachChild(node, answers);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'useStorage') answers(node.initializer);
    else ts.forEachChild(node, visit);
  };
  visit(parse(name, text));
  return out;
}

describe('only the session\'s instance is written with', () => {
  it('nothing but instance.ts takes `db` from lib/firebase', () => {
    const sources = all.filter((f) => !isTest(f));
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.filter((f) => takesDb(f, readFileSync(f, 'utf8'))).map((f) => relative(SRC, f))).toEqual(['lib/account/instance.ts']);
  });

  it.each([
    ['by name', "import { auth, db } from '@/lib/firebase';", true],
    ['by another name', "import { db as store } from '../firebase';", true],
    ['all of it', "import * as fb from '@/lib/firebase';", true],
    ['passed on', "export { db } from './firebase';", true],
    ['everything passed on', "export * from './firebase';", true],
    ['at run time', "const { db } = await import('@/lib/firebase');", true],
    ['not at all', "import { auth } from '@/lib/firebase';", false],
    ['a type', "import type { db } from '@/lib/firebase';", false],
    ['the SDK\'s own', "import * as sdk from 'firebase/firestore';", false],
    ['a comment', "// import { db } from '@/lib/firebase';", false],
  ])('it sees `db` taken %s', (_how, text, want) => {
    expect(takesDb('x.ts', text)).toBe(want);
  });
});

describe('no test gives a storage mode', () => {
  it('every `useStorage` a test stands in for answers with a driver alone', () => {
    const tests = [...all.filter(isTest), ...readdirSync(join(SRC, '..', 'emulator-tests'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => join(SRC, '..', 'emulator-tests', f))];
    const given = tests.filter((f) => /useStorage:/.test(readFileSync(f, 'utf8')));
    expect(given.length).toBeGreaterThan(20);
    expect(given.flatMap((f) => extrasOfStorage(f, readFileSync(f, 'utf8')).map((x) => `${relative(SRC, f)} ${x}`))).toEqual([]);
  });

  it.each([
    ['a mode', "vi.mock('x', () => ({ useStorage: () => ({ mode: 'cloud', driver }) }));", ['mode']],
    ['the switch', "vi.mock('x', () => ({ useStorage: vi.fn(() => ({ driver, switchMode: vi.fn() })) }));", ['switchMode']],
    ['a spread', "vi.mock('x', () => ({ useStorage: () => ({ ...h }) }));", ['SpreadAssignment']],
    ['a driver\'s own mode', "vi.mock('x', () => ({ useStorage: () => ({ driver: { mode: 'cloud' } }) }));", []],
  ])('it sees %s', (_what, text, want) => {
    expect(extrasOfStorage('x.ts', text)).toEqual(want);
  });
});
