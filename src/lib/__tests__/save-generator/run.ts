// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Runs many sequences of one scope and says what failed, each kind of failure with its shortest example. */
import { expect, vi } from 'vitest';
import { fakeLocalStorage } from '../fake-account';
import { sequenceOf, type Scope } from './events';
import { met, Sequence, shortened, type Failure } from './sequence';

/** Timers and the clock are the test's; the driver's console lines are not wanted. */
export function setUp(): void {
  fakeLocalStorage();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
}

/** Failures are shortened up to this many: the first ones of a broken driver say enough. */
const SHORTEN = 10;

export interface Range { seed: number; runs: number; from?: number }

/**
 * What every scope runs. ⚠️ A failure is the driver's until its trace says
 * otherwise: never lower the number, and never relax a check in `sequence.ts`
 * without putting the known faults back to see each still caught.
 * Another range, for a larger run: SAVE_GEN_SEED=7 SAVE_GEN_RUNS=200000.
 */
export const RANGE: Range = {
  seed: Number(process.env.SAVE_GEN_SEED ?? 1),
  runs: Number(process.env.SAVE_GEN_RUNS ?? 40_000),
};
export const TIME_LIMIT = 30 * 60_000;

/**
 * `runs` sequences of `seed`. A failure prints its events as JSON: pinned in
 * `fixed-cases.test.ts`, they stay a case whatever becomes of the generator.
 */
export async function expectNoFailure(o: Scope, { seed, runs, from = 0 }: Range): Promise<typeof met> {
  const shortest = new Map<string, Failure>();
  let failed = 0;
  let first = '';
  for (let i = from; i < from + runs; i++) {
    const f = await new Sequence(sequenceOf(seed, i, o), o).run();
    if (!f) continue;
    if (failed++ === 0) first = `seed ${seed}, sequence ${i}`;
    if (failed > SHORTEN) continue;
    const s = await shortened(f, o);
    const known = shortest.get(f.kind);
    if (!known || s.trace.length < known.trace.length) shortest.set(f.kind, s);
  }
  const said = [...shortest.values()].map((f) =>
    `── ${f.kind}: ${f.why}\n     ${f.trace.join('\n     ')}\n     ${JSON.stringify(f.events)}`);
  expect(failed, `${failed} of ${runs} sequences failed, first ${first}\n${said.join('\n')}`).toBe(0);
  return met;
}
