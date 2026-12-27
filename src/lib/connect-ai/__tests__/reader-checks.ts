// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the relay's reader accepts of a copy, written by hand from `copySchema` and `contentSchema` in the landing
 * page repository's `functions/src/mcp/tools/cfd.ts` (v0.28.0). One value it does not accept and the assistant can read
 * nothing. It is stricter in one way: the reader drops a field it does not know, and here such a field is a fault.
 */
type Check = (value: unknown, at: string, faults: string[]) => void;
type Shape = Record<string, Check>;

const must = (test: (value: unknown) => boolean): Check => (value, at, faults) => {
  if (!test(value)) faults.push(at);
};
const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

const text = (max: number) => must((v) => typeof v === 'string' && v.length <= max);
const number = must(Number.isFinite);
const yesNo = must((v) => typeof v === 'boolean');
const whole = must((v) => Number.isInteger(v) && (v as number) >= 0);
const oneOf = (...values: unknown[]) => must((v) => values.includes(v));
const orNull = (check: Check): Check => (v, at, faults) => { if (v !== null) check(v, at, faults); };
const optional = (check: Check): Check => (v, at, faults) => { if (v !== undefined) check(v, at, faults); };

const realDate = must((v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const time = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(v);
});

const shape = (fields: Shape): Check => (value, at, faults) => {
  if (!isMap(value)) {
    faults.push(at);
    return;
  }
  for (const [name, check] of Object.entries(fields)) check(value[name], `${at}.${name}`, faults);
  for (const name of Object.keys(value)) if (!(name in fields)) faults.push(`${at}.${name} is not known`);
};
const list = (item: Check, max: number): Check => (value, at, faults) => {
  if (!Array.isArray(value) || value.length > max) {
    faults.push(at);
    return;
  }
  value.forEach((v, i) => item(v, `${at}[${i}]`, faults));
};

const counts = must((v) => isMap(v) && Object.keys(v).length <= 200
  && Object.values(v).every((n) => Number.isSafeInteger(n) && (n as number) >= 0));
const rows: Check = (value, at, faults) => {
  list(shape({ date: realDate, counts }), 5_000)(value, at, faults);
  const dates = (Array.isArray(value) ? value : []).map((r: { date?: unknown }) => r.date);
  if (new Set(dates).size !== dates.length) faults.push(`${at}: a date twice`);
};
const PERIODS: Record<string, Shape> = {
  all: {}, days: { value: number }, range: { start: realDate, end: realDate },
};
const period: Check = (value, at, faults) => {
  const kind = String((value as { kind?: unknown } | null)?.kind);
  if (Object.hasOwn(PERIODS, kind)) shape({ kind: oneOf(kind), ...PERIODS[kind] })(value, at, faults);
  else faults.push(`${at}.kind`);
};

const HEAD: Shape = {
  schema: oneOf('spert-cfd-ai-snapshot/1'),
  revision: must((v) => typeof v === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(v)),
  capturedAt: must((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)),
  appVersion: text(64),
  paired: shape({ id: text(1_500), name: text(200), open: yesNo }),
};
const CONTENT: Shape = {
  workflow: list(shape({
    id: text(200),
    name: text(200),
    category: oneOf('backlog', 'active', 'done'),
    wipLimit: optional(must((v) => Number.isFinite(v) && (v as number) > 0)),
    order: number,
  }), 100),
  snapshots: rows,
  metrics: list(shape({
    period,
    label: text(200),
    currentInApp: yesNo,
    effective: shape({ firstDate: orNull(realDate), lastDate: orNull(realDate), snapshots: whole, spanDays: whole }),
    values: list(shape({ label: text(200), shown: text(100), detail: text(500), raw: orNull(number), unit: text(100) }), 10),
    overLimit: list(shape({ state: text(200), current: number, limit: number }), 100),
    warnings: list(text(500), 10),
  }), 10),
  truncatedBefore: orNull(realDate),
  degraded: orNull(oneOf('other_periods_left_out', 'rows_left_out')),
};

/** Where the reader would refuse this copy; none when it can be read. */
export function readerFaults(copy: unknown): string[] {
  const faults: string[] = [];
  const open = (copy as { paired?: { open?: unknown } } | null)?.paired?.open === true;
  shape(open ? { ...HEAD, ...CONTENT } : HEAD)(copy, 'copy', faults);
  return faults;
}
