// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** A project as single values by path, so that the checks can compare two of them. */
import type { Raw } from '../fake-account';

export type Values = Map<string, unknown>;

const STATE_FIELDS = ['name', 'color', 'category', 'wipLimit', 'order'];
export const json = (x: unknown) => JSON.stringify(x);

function addState(m: Values, s: Raw): void {
  m.set(`st/${s.id}`, true);
  for (const f of STATE_FIELDS) if (s[f] !== undefined && s[f] !== null) m.set(`st/${s.id}/${f}`, s[f]);
}

function addDay(m: Values, d: Raw): void {
  const day = `day/${d.date.slice(-2)}`;
  m.set(day, true);
  for (const [s, n] of Object.entries(d.counts)) if (n !== undefined) m.set(`${day}/${s}`, n);
}

/** `name`, `set/<setting>`, `st/<id>`, `st/<id>/<field>`, `day/<dd>`, `day/<dd>/<state>`. A 0 is a value: a missing count is not one. */
export function valuesOf(p: Raw): Values {
  const m: Values = new Map([['name', p.name]]);
  for (const [k, v] of Object.entries(p.settings ?? {})) m.set(`set/${k}`, json(v));
  for (const s of p.workflow ?? []) if (typeof s?.name === 'string') addState(m, s);
  for (const d of p.snapshots ?? []) if (/^\d{4}-/.test(d?.date ?? '')) addDay(m, d);
  return m;
}

/** The day or state a value belongs to. */
export const entityOf = (k: string) => k.split('/').slice(0, 2).join('/');
/** The path of a whole day or state. */
export const isWhole = (k: string) => /^(day|st)\/[^/]+$/.test(k);
/** A value of a day or state that says something: not the entity itself, nor a state's place. */
export const isContent = (k: string) => !isWhole(k) && !k.endsWith('/order');

export const changed = (a: Values, b: Values) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));

/** The row and the state in the fixture that CFD cannot read: nobody may touch them. */
export const unreadable = (p: Raw) =>
  json([
    (p.snapshots ?? []).filter((d: Raw) => d?.date === 'junk'),
    (p.workflow ?? []).filter((s: Raw) => s?.id === 'junk'),
  ]);

/** A project in one line of a trace. */
export function inShort(p: Raw): string {
  const counts = [...valuesOf(p)]
    .filter(([k]) => k.startsWith('day/') && k.split('/').length === 3)
    .map(([k, v]) => `${k.slice(4)}=${v}`)
    .join(' ');
  const empty = (p.snapshots ?? [])
    .filter((d: Raw) => !Object.values(d.counts ?? {}).some(Boolean) && d.date !== 'junk')
    .map((d: Raw) => ` ${d.date.slice(-2)}(0)`)
    .join('');
  return `"${p.name}" ${counts}${empty}`;
}
